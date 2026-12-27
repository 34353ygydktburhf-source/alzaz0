mod storage;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use storage::{BackupEntry, BackupSaveResult, DesktopStorageManager, SaveResult};
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

struct AppState {
    storage: Arc<DesktopStorageManager>,
    pending_exit_count: Arc<AtomicUsize>,
    pending_exit_state_known: Arc<AtomicBool>,
    allow_close_after_backup: Arc<AtomicBool>,
    close_backup_in_progress: Arc<AtomicBool>,
    desktop_ready: Arc<AtomicBool>,
    storage_load_failed: Arc<AtomicBool>,
}

#[tauri::command]
async fn load_store_data(state: State<'_, AppState>) -> Result<HashMap<String, String>, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.load_store_data())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_store_data(
    state: State<'_, AppState>,
    snapshot: HashMap<String, String>,
) -> Result<SaveResult, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.save_store_data(snapshot))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_backup(
    state: State<'_, AppState>,
    snapshot: HashMap<String, String>,
    reason: String,
) -> Result<BackupSaveResult, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.save_backup(snapshot, reason))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_backup_dir(state: State<'_, AppState>) -> Result<String, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.get_backup_dir())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_backup_dir(state: State<'_, AppState>) -> Result<SaveResult, String> {
    let storage = Arc::clone(&state.storage);
    let dir = tauri::async_runtime::spawn_blocking(move || storage.get_backup_dir())
        .await
        .map_err(|e| e.to_string())??;

    #[cfg(target_os = "windows")]
    {
        let status = std::process::Command::new("explorer").arg(&dir).spawn();
        return Ok(SaveResult { ok: status.is_ok() });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = dir;
        Ok(SaveResult { ok: false })
    }
}

#[tauri::command]
async fn choose_backup_dir(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("اختر مجلد حفظ النسخة الاحتياطية")
        .pick_folder(move |folder| {
            let _ = tx.send(folder);
        });

    let selected = rx.await.ok().flatten();
    let Some(folder_path) = selected else {
        return Ok(None);
    };

    let path_str = folder_path.to_string();
    let storage = Arc::clone(&state.storage);
    let resolved = tauri::async_runtime::spawn_blocking(move || storage.set_backup_dir(path_str))
        .await
        .map_err(|e| e.to_string())??;

    Ok(Some(resolved))
}

#[tauri::command]
async fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupEntry>, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.list_backups())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_backup(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<Option<HashMap<String, String>>, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.restore_backup(file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_backup(state: State<'_, AppState>, file_path: String) -> Result<bool, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.delete_backup(file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_export_file(
    state: State<'_, AppState>,
    file_name: String,
    content: String,
) -> Result<BackupSaveResult, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.save_export_file(file_name, content))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_pending_exit_state(state: State<'_, AppState>, pending_count: Option<usize>) {
    if let Some(count) = pending_count {
        state.pending_exit_count.store(count, Ordering::SeqCst);
        state.pending_exit_state_known.store(true, Ordering::SeqCst);
    } else {
        state
            .pending_exit_state_known
            .store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
fn mark_desktop_ready(state: State<'_, AppState>) {
    state.desktop_ready.store(true, Ordering::SeqCst);
    state.storage_load_failed.store(false, Ordering::SeqCst);
}

#[tauri::command]
fn mark_desktop_load_failed(state: State<'_, AppState>) {
    state.desktop_ready.store(false, Ordering::SeqCst);
    state.storage_load_failed.store(true, Ordering::SeqCst);
}

/// Allows the window to close only after the frontend has flushed its latest snapshot
/// and verified a final backup.
#[tauri::command]
fn complete_app_close(
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if state.storage_load_failed.load(Ordering::SeqCst)
        || !state.desktop_ready.load(Ordering::SeqCst)
    {
        state
            .close_backup_in_progress
            .store(false, Ordering::SeqCst);
        return Err("لا يمكن إغلاق التطبيق قبل اكتمال تحميل قاعدة البيانات المحلية.".to_string());
    }

    if !state.pending_exit_state_known.load(Ordering::SeqCst) {
        state
            .close_backup_in_progress
            .store(false, Ordering::SeqCst);
        return Err(
            "تعذر التحقق من الفواتير المعلقة. انتظر اكتمال تحميل بيانات الوردية ثم حاول مرة أخرى."
                .to_string(),
        );
    }

    let pending = state.pending_exit_count.load(Ordering::SeqCst);
    if pending > 0 {
        state
            .close_backup_in_progress
            .store(false, Ordering::SeqCst);
        return Err(format!(
            "تم إيقاف الإغلاق لوجود {} فاتورة معلقة. أغلق الفواتير المعلقة ثم حاول مرة أخرى.",
            pending
        ));
    }

    state.allow_close_after_backup.store(true, Ordering::SeqCst);
    window.close().map_err(|error| {
        state
            .allow_close_after_backup
            .store(false, Ordering::SeqCst);
        format!("تعذر إغلاق نافذة التطبيق بعد النسخ الاحتياطي: {error}")
    })
}

/// Resets the close handshake when persistence or backup verification fails.
#[tauri::command]
fn cancel_app_close(state: State<'_, AppState>) {
    state
        .close_backup_in_progress
        .store(false, Ordering::SeqCst);
    state
        .allow_close_after_backup
        .store(false, Ordering::SeqCst);
}

#[tauri::command]
async fn open_external(
    app: tauri::AppHandle,
    app_url: String,
    web_url: String,
) -> Result<SaveResult, String> {
    if app.opener().open_url(&app_url, None::<&str>).is_ok() {
        return Ok(SaveResult { ok: true });
    }
    if app.opener().open_url(&web_url, None::<&str>).is_ok() {
        return Ok(SaveResult { ok: true });
    }
    Ok(SaveResult { ok: false })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir().map_err(|error| {
                std::io::Error::other(format!(
                    "تعذر تحديد مجلد بيانات LIV Cashier: {error}"
                ))
            })?;

            let storage = Arc::new(
                DesktopStorageManager::new(app_data_dir).map_err(|error| {
                    std::io::Error::new(
                        std::io::ErrorKind::Other,
                        format!("تعذر تهيئة قاعدة بيانات LIV Cashier: {error}"),
                    )
                })?,
            );
            let pending_exit_count = Arc::new(AtomicUsize::new(0));
            let pending_exit_state_known = Arc::new(AtomicBool::new(false));
            let allow_close_after_backup = Arc::new(AtomicBool::new(false));
            let close_backup_in_progress = Arc::new(AtomicBool::new(false));
            let desktop_ready = Arc::new(AtomicBool::new(false));
            let storage_load_failed = Arc::new(AtomicBool::new(false));

            app.manage(AppState {
                storage,
                pending_exit_count,
                pending_exit_state_known,
                allow_close_after_backup,
                close_backup_in_progress,
                desktop_ready,
                storage_load_failed,
            });


            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();

                // If the database could not be hydrated, allow the user to close the
                // diagnostic screen without writing an empty snapshot over the database.
                if state.storage_load_failed.load(Ordering::SeqCst) {
                    return;
                }

                // Never snapshot localStorage while the initial disk hydration is pending.
                if !state.desktop_ready.load(Ordering::SeqCst) {
                    api.prevent_close();
                    window
                        .app_handle()
                        .dialog()
                        .message("ما زال البرنامج يحمّل قاعدة البيانات المحلية. انتظر ظهور الشاشة الرئيسية ثم أغلق التطبيق.")
                        .title("تحميل بيانات LIV Cashier")
                        .kind(MessageDialogKind::Info)
                        .buttons(MessageDialogButtons::OkCustom("موافق".to_string()))
                        .show(|_| {});
                    return;
                }

                // The second close request is allowed only after a frontend-confirmed
                // SQLite save and a read-back-verified final backup.
                if state.allow_close_after_backup.swap(false, Ordering::SeqCst) {
                    state.close_backup_in_progress.store(false, Ordering::SeqCst);
                    return;
                }

                if !state.pending_exit_state_known.load(Ordering::SeqCst) {
                    api.prevent_close();
                    state.close_backup_in_progress.store(false, Ordering::SeqCst);
                    window
                        .app_handle()
                        .dialog()
                        .message("لم يكتمل التحقق من الفواتير المعلقة بعد. انتظر تحميل بيانات الوردية ثم حاول الإغلاق مرة أخرى.")
                        .title("تعذر التحقق من حالة نقطة البيع")
                        .kind(MessageDialogKind::Info)
                        .buttons(MessageDialogButtons::OkCustom("موافق".to_string()))
                        .show(|_| {});
                    return;
                }

                let pending = state.pending_exit_count.load(Ordering::SeqCst);
                if pending > 0 {
                    api.prevent_close();
                    state.close_backup_in_progress.store(false, Ordering::SeqCst);
                    let message = format!(
                        "يوجد {} فاتورة معلقة أو إجراء غير مكتمل في نقطة البيع.\\nيرجى استئناف الفواتير المعلقة أو حسمها وإغلاق الوردية قبل إغلاق التطبيق.",
                        pending
                    );
                    window
                        .app_handle()
                        .dialog()
                        .message(message)
                        .title("لا يمكن إغلاق النظام حالياً")
                        .kind(MessageDialogKind::Warning)
                        .buttons(MessageDialogButtons::OkCustom("العودة للنظام".to_string()))
                        .show(|_| {});
                    return;
                }

                api.prevent_close();
                if state.close_backup_in_progress.swap(true, Ordering::SeqCst) {
                    return;
                }

                // The frontend owns the freshest localStorage snapshot. Ask it to save
                // that exact state and create the final backup before Rust closes.
                if let Err(error) = window.emit("liv:prepare-close", ()) {
                    state.close_backup_in_progress.store(false, Ordering::SeqCst);
                    window
                        .app_handle()
                        .dialog()
                        .message(format!(
                            "تعذر بدء حفظ بيانات التطبيق قبل الإغلاق: {error}"
                        ))
                        .title("تعذر إغلاق التطبيق")
                        .kind(MessageDialogKind::Error)
                        .buttons(MessageDialogButtons::OkCustom("العودة للنظام".to_string()))
                        .show(|_| {});
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_store_data,
            save_store_data,
            save_backup,
            get_backup_dir,
            open_backup_dir,
            choose_backup_dir,
            list_backups,
            restore_backup,
            delete_backup,
            save_export_file,
            set_pending_exit_state,
            mark_desktop_ready,
            mark_desktop_load_failed,
            complete_app_close,
            cancel_app_close,
            open_external
        ])
        .run(tauri::generate_context!())
        .expect("error while running LIV Cashier");
}
