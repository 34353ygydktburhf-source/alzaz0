mod storage;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use storage::{BackupEntry, BackupSaveResult, DesktopStorageManager, SaveResult};
use tauri::{Manager, State, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

struct AppState {
    storage: Arc<DesktopStorageManager>,
    pending_exit_count: Arc<AtomicUsize>,
    close_allowed: AtomicBool,
}

#[tauri::command]
async fn load_store_data(
    state: State<'_, AppState>,
) -> Result<Option<HashMap<String, String>>, String> {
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
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_backup_dir(state: State<'_, AppState>) -> Result<SaveResult, String> {
    let storage = Arc::clone(&state.storage);
    let dir = tauri::async_runtime::spawn_blocking(move || storage.get_backup_dir())
        .await
        .map_err(|e| e.to_string())?;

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
    let resolved =
        tauri::async_runtime::spawn_blocking(move || storage.set_backup_dir(path_str))
            .await
            .map_err(|e| e.to_string())??;

    Ok(Some(resolved))
}

#[tauri::command]
async fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupEntry>, String> {
    let storage = Arc::clone(&state.storage);
    tauri::async_runtime::spawn_blocking(move || storage.list_backups())
        .await
        .map_err(|e| e.to_string())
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
fn set_pending_exit_state(state: State<'_, AppState>, pending_count: usize) {
    state
        .pending_exit_count
        .store(pending_count, Ordering::Relaxed);
}

#[tauri::command]
fn confirm_desktop_close(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.close_allowed.store(true, Ordering::Release);

    // Let the IPC response reach the renderer before closing its WebView.
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100));
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.close();
        }
    });

    Ok(())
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
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");

            let storage = Arc::new(
                DesktopStorageManager::new(app_data_dir).map_err(std::io::Error::other)?,
            );
            let pending_exit_count = Arc::new(AtomicUsize::new(0));

            app.manage(AppState {
                storage,
                pending_exit_count,
                close_allowed: AtomicBool::new(false),
            });


            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let pending = state.pending_exit_count.load(Ordering::Relaxed);

                if pending > 0 {
                    api.prevent_close();
                    let msg = format!(
                        "يوجد {} فاتورة معلقة أو إجراء غير مكتمل في نقطة البيع.\nيرجى استئناف الفواتير المعلقة أو حسمها وإغلاق الوردية قبل إغلاق التطبيق.",
                        pending
                    );
                    window
                        .app_handle()
                        .dialog()
                        .message(msg)
                        .title("لا يمكن إغلاق النظام حالياً")
                        .kind(MessageDialogKind::Warning)
                        .buttons(MessageDialogButtons::OkCustom("العودة للنظام".to_string()))
                        .show(|_| {});
                    return;
                }

                // Do not close until the WebView has flushed the latest localStorage
                // snapshot into SQLite and created a final, verified backup.
                if state.close_allowed.swap(false, Ordering::AcqRel) {
                    return;
                }
                api.prevent_close();
                let eval_result = window
                    .app_handle()
                    .get_webview_window(window.label())
                    .ok_or_else(|| "نافذة التطبيق غير متاحة".to_string())
                    .and_then(|webview| {
                        webview
                            .eval("window.dispatchEvent(new Event('liv:desktop-close-requested'))")
                            .map_err(|error| error.to_string())
                    });

                if let Err(error) = eval_result {
                    window
                        .app_handle()
                        .dialog()
                        .message(format!(
                            "تعذّر بدء حفظ البيانات قبل الإغلاق: {}",
                            error
                        ))
                        .title("تعذّر إغلاق النظام بأمان")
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
            confirm_desktop_close,
            open_external
        ])
        .run(tauri::generate_context!())
        .expect("error while running LIV Cashier");
}
