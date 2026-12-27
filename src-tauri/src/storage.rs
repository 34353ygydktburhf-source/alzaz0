use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_BACKUPS_TO_KEEP: usize = 10;
const BACKUP_FOLDER_NAME: &str = "النسخة الاحتياطية";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupEntry {
    #[serde(rename = "fileName")]
    pub file_name: String,
    #[serde(rename = "filePath")]
    pub file_path: String,
    pub reason: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveResult {
    pub ok: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct BackupSaveResult {
    pub ok: bool,
    #[serde(rename = "filePath", skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(rename = "backupDir", skip_serializing_if = "Option::is_none")]
    pub backup_dir: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct DesktopConfig {
    #[serde(rename = "backupDir")]
    backup_dir: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct BackupPayload {
    app: String,
    version: u32,
    reason: String,
    #[serde(rename = "createdAt")]
    created_at: String,
    snapshot: HashMap<String, String>,
}

pub struct DesktopStorageManager {
    data_dir: PathBuf,
    db_file: PathBuf,
    legacy_store_file: PathBuf,
    config_file: PathBuf,
    io_lock: Mutex<()>,
}

impl DesktopStorageManager {
    pub fn new(app_data_dir: PathBuf) -> Result<Self, String> {
        let data_dir = app_data_dir.join("data");
        let db_file = data_dir.join("store.db");
        let legacy_store_file = data_dir.join("store-data.json");
        let config_file = app_data_dir.join("desktop-config.json");
        fs::create_dir_all(&data_dir)
            .map_err(|e| format!("تعذر إنشاء مجلد بيانات التطبيق: {e}"))?;

        let manager = Self {
            data_dir,
            db_file,
            legacy_store_file,
            config_file,
            io_lock: Mutex::new(()),
        };

        // Recover staged config/data/backup files before loading the database or
        // resolving the configured backup directory.
        manager.recover_atomic_files(manager.data_dir.parent().unwrap_or(&manager.data_dir))?;
        manager.recover_atomic_files(&manager.data_dir)?;
        manager.init_and_migrate_db()?;

        // The primary SQLite database remains usable when an optional external
        // backup drive is disconnected. Keep its configured path unchanged and
        // report backup errors through the backup commands/UI instead.
        if let Ok(backup_dir) = manager.get_backup_dir() {
            manager.recover_atomic_files(Path::new(&backup_dir))?;
        }
        Ok(manager)
    }

    /// Restores interrupted atomic replacements before the application reads those files.
    /// A rollback file is created only after the previous target has been moved aside.
    fn recover_atomic_files(&self, directory: &Path) -> Result<(), String> {
        if !directory.exists() {
            return Ok(());
        }

        let entries = fs::read_dir(directory).map_err(|error| {
            format!(
                "تعذر فحص ملفات الاسترداد في {}: {error}",
                directory.display()
            )
        })?;
        let mut rollbacks: Vec<(PathBuf, PathBuf, SystemTime)> = Vec::new();

        for entry in entries {
            let entry = entry.map_err(|error| {
                format!(
                    "تعذر قراءة أحد ملفات الاسترداد في {}: {error}",
                    directory.display()
                )
            })?;
            let path = entry.path();
            let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let Some(stem) = file_name.strip_suffix(".rollback") else {
                continue;
            };
            let Some(separator) = stem.rfind('.') else {
                continue;
            };
            if stem[separator + 1..].parse::<u128>().is_err() {
                continue;
            }

            let target_name = stem[..separator].to_string();
            if target_name.is_empty() {
                continue;
            }
            let metadata = entry
                .metadata()
                .map_err(|error| format!("تعذر فحص ملف الاسترداد {}: {error}", path.display()))?;
            if !metadata.is_file() {
                continue;
            }
            let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            rollbacks.push((path, directory.join(target_name), modified));
        }

        // If several rollback generations exist for one target, restore the newest
        // one first. Never overwrite a target that already exists.
        rollbacks.sort_by(|left, right| right.2.cmp(&left.2));
        for (rollback_path, target_path, _) in rollbacks {
            if target_path.exists() {
                continue;
            }
            fs::rename(&rollback_path, &target_path).map_err(|error| {
                format!(
                    "تعذر استعادة الملف السليم {} من {}: {error}",
                    target_path.display(),
                    rollback_path.display()
                )
            })?;
        }

        Ok(())
    }

    fn open_db(&self) -> rusqlite::Result<Connection> {
        let conn = Connection::open(&self.db_file)?;
        conn.busy_timeout(Duration::from_millis(5000))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;
             CREATE TABLE IF NOT EXISTS kv_store (
               key TEXT PRIMARY KEY,
               value TEXT NOT NULL,
               updated_at TEXT NOT NULL
             );",
        )?;
        Ok(conn)
    }

    /// Initializes SQLite schema and performs a one-time safe migration from legacy store-data.json
    /// if the database is empty and the JSON file exists.
    fn init_and_migrate_db(&self) -> Result<(), String> {
        let _guard = self
            .io_lock
            .lock()
            .map_err(|_| "IO lock poisoned".to_string())?;
        let mut conn = self.open_db().map_err(|e| e.to_string())?;

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM kv_store", [], |row| row.get(0))
            .map_err(|e| format!("تعذر فحص قاعدة بيانات التطبيق قبل ترحيل البيانات: {e}"))?;

        if count == 0 && self.legacy_store_file.exists() {
            // Never silently continue with an empty database when legacy user data exists
            // but cannot be read or parsed; that would make the next backup look valid but empty.
            let raw = fs::read_to_string(&self.legacy_store_file)
                .map_err(|e| format!("تعذر قراءة ملف بيانات التطبيق القديم: {e}"))?;
            let snapshot = serde_json::from_str::<HashMap<String, String>>(&raw)
                .map_err(|e| format!("ملف بيانات التطبيق القديم تالف أو غير صالح: {e}"))?;

            if !snapshot.is_empty() {
                let now = Utc::now().to_rfc3339();
                let tx = conn.transaction().map_err(|e| e.to_string())?;
                {
                    let mut stmt = tx
                        .prepare(
                            "INSERT INTO kv_store (key, value, updated_at)
                             VALUES (?1, ?2, ?3)
                             ON CONFLICT(key) DO UPDATE SET
                               value = excluded.value,
                               updated_at = excluded.updated_at",
                        )
                        .map_err(|e| e.to_string())?;
                    for (key, value) in &snapshot {
                        stmt.execute(params![key, value, now])
                            .map_err(|e| e.to_string())?;
                    }
                }
                tx.commit().map_err(|e| e.to_string())?;

                // Keep legacy JSON safely as a backup copy after successful migration.
                let migrated_path = self.data_dir.join("store-data.json.migrated");
                if !migrated_path.exists() {
                    let _ = fs::rename(&self.legacy_store_file, migrated_path);
                }
            }
        }

        Ok(())
    }

    /// Writes bytes through a same-directory temporary file and preserves the old file
    /// until the replacement has been successfully renamed into place.
    fn atomic_write_bytes(&self, file_path: &Path, bytes: &[u8]) -> std::io::Result<()> {
        if let Some(parent) = file_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let file_name = file_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("data.bin");
        let temp_path = file_path.with_file_name(format!("{file_name}.{nanos}.tmp"));
        let rollback_path = file_path.with_file_name(format!("{file_name}.{nanos}.rollback"));

        let write_result = (|| -> std::io::Result<()> {
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp_path)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);

            let had_previous_file = file_path.exists();
            if had_previous_file {
                fs::rename(file_path, &rollback_path)?;
            }

            match fs::rename(&temp_path, file_path) {
                Ok(()) => {
                    if had_previous_file {
                        // The new file is already committed. A stale rollback file is
                        // harmless and safer than reporting failure after replacing it.
                        let _ = fs::remove_file(&rollback_path);
                    }
                    Ok(())
                }
                Err(error) => {
                    if had_previous_file {
                        let _ = fs::rename(&rollback_path, file_path);
                    }
                    Err(error)
                }
            }
        })();

        if write_result.is_err() {
            let _ = fs::remove_file(&temp_path);
            // Keep a rollback file if restoring it failed; never delete the last valid copy.
        }
        write_result
    }

    /// Windows-safe atomic JSON write (used for desktop-config.json and backup files).
    fn atomic_write_json<T: Serialize>(
        &self,
        file_path: &Path,
        payload: &T,
    ) -> std::io::Result<()> {
        let serialized = serde_json::to_vec_pretty(payload)
            .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
        self.atomic_write_bytes(file_path, &serialized)
    }

    pub fn get_backup_dir(&self) -> Result<String, String> {
        if self.config_file.exists() {
            let content = fs::read_to_string(&self.config_file)
                .map_err(|error| format!("تعذر قراءة إعدادات النسخ الاحتياطي: {error}"))?;
            let config = serde_json::from_str::<DesktopConfig>(&content)
                .map_err(|error| format!("إعدادات مجلد النسخ الاحتياطي تالفة: {error}"))?;

            if let Some(directory) = config.backup_dir {
                let path = PathBuf::from(&directory);
                fs::create_dir_all(&path).map_err(|error| {
                    format!(
                        "تعذر الوصول إلى مجلد النسخ الاحتياطي المحدد {}: {error}",
                        path.display()
                    )
                })?;
                let canonical = path.canonicalize().map_err(|error| {
                    format!("تعذر تحديد المسار النهائي لمجلد النسخ الاحتياطي: {error}")
                })?;
                return Ok(canonical.to_string_lossy().to_string());
            }
        }

        let default_dir = self
            .data_dir
            .parent()
            .unwrap_or(&self.data_dir)
            .join(BACKUP_FOLDER_NAME);
        fs::create_dir_all(&default_dir)
            .map_err(|error| format!("تعذر إنشاء مجلد النسخ الاحتياطي الافتراضي: {error}"))?;
        let canonical = default_dir
            .canonicalize()
            .map_err(|error| format!("تعذر تحديد مجلد النسخ الاحتياطي الافتراضي: {error}"))?;
        Ok(canonical.to_string_lossy().to_string())
    }

    pub fn set_backup_dir(&self, dir_path: String) -> Result<String, String> {
        let _guard = self
            .io_lock
            .lock()
            .map_err(|_| "تعذر قفل إعدادات النسخ الاحتياطي".to_string())?;
        let requested = dir_path.trim();
        if requested.is_empty() {
            return Err("مسار مجلد النسخ الاحتياطي غير صالح.".to_string());
        }

        let base = PathBuf::from(requested);
        fs::create_dir_all(&base)
            .map_err(|error| format!("تعذر إنشاء مجلد النسخ الاحتياطي: {error}"))?;
        if !base.is_dir() {
            return Err("المسار المحدد ليس مجلدًا صالحًا.".to_string());
        }

        let resolved = if base
            .file_name()
            .and_then(|name| name.to_str())
            .map(|name| name == BACKUP_FOLDER_NAME)
            .unwrap_or(false)
        {
            base
        } else {
            base.join(BACKUP_FOLDER_NAME)
        };
        fs::create_dir_all(&resolved)
            .map_err(|error| format!("تعذر إنشاء مجلد النسخ الاحتياطي: {error}"))?;
        let canonical = resolved
            .canonicalize()
            .map_err(|error| format!("تعذر تحديد المسار النهائي لمجلد النسخ الاحتياطي: {error}"))?;
        let resolved_str = canonical.to_string_lossy().to_string();
        let config = DesktopConfig {
            backup_dir: Some(resolved_str.clone()),
        };
        self.atomic_write_json(&self.config_file, &config)
            .map_err(|error| format!("تعذر حفظ إعدادات النسخ الاحتياطي: {error}"))?;
        Ok(resolved_str)
    }

    pub fn load_store_data(&self) -> Result<HashMap<String, String>, String> {
        let _guard = self
            .io_lock
            .lock()
            .map_err(|_| "تعذر قفل قاعدة البيانات للقراءة".to_string())?;
        self.load_store_data_unlocked()
    }

    fn load_store_data_unlocked(&self) -> Result<HashMap<String, String>, String> {
        let conn = self
            .open_db()
            .map_err(|e| format!("تعذر فتح قاعدة بيانات التطبيق: {e}"))?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM kv_store")
            .map_err(|e| format!("تعذر تجهيز قراءة بيانات التطبيق: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                let key: String = row.get(0)?;
                let value: String = row.get(1)?;
                Ok((key, value))
            })
            .map_err(|e| format!("تعذر قراءة بيانات التطبيق: {e}"))?;

        let mut map = HashMap::new();
        for row in rows {
            let (key, value) =
                row.map_err(|e| format!("بيانات قاعدة البيانات غير قابلة للقراءة: {e}"))?;
            map.insert(key, value);
        }
        Ok(map)
    }
    /// Writes only changed/added keys and removes deleted keys inside one atomic SQLite transaction.
    pub fn save_store_data(&self, snapshot: HashMap<String, String>) -> SaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(_) => return SaveResult { ok: false },
        };
        self.save_store_data_unlocked(snapshot)
    }

    fn save_store_data_unlocked(&self, snapshot: HashMap<String, String>) -> SaveResult {
        let result = (|| -> rusqlite::Result<()> {
            let mut conn = self.open_db()?;
            let now = Utc::now().to_rfc3339();
            let tx = conn.transaction()?;

            // Remove keys that are no longer present in the snapshot.
            let existing_keys: Vec<String> = {
                let mut stmt = tx.prepare("SELECT key FROM kv_store")?;
                let keys = stmt
                    .query_map([], |row| row.get::<_, String>(0))?
                    .collect::<rusqlite::Result<Vec<String>>>()?;
                keys
            };
            let incoming_keys: HashSet<&String> = snapshot.keys().collect();
            {
                let mut del_stmt = tx.prepare("DELETE FROM kv_store WHERE key = ?1")?;
                for key in existing_keys {
                    if !incoming_keys.contains(&key) {
                        del_stmt.execute(params![key])?;
                    }
                }
            }

            // Upsert only keys whose value actually changed.
            {
                let mut upsert_stmt = tx.prepare(
                    "INSERT INTO kv_store (key, value, updated_at)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(key) DO UPDATE SET
                       value = excluded.value,
                       updated_at = excluded.updated_at
                     WHERE kv_store.value != excluded.value",
                )?;
                for (key, value) in &snapshot {
                    upsert_stmt.execute(params![key, value, now])?;
                }
            }

            tx.commit()?;
            Ok(())
        })();

        SaveResult { ok: result.is_ok() }
    }
    pub fn save_backup(
        &self,
        snapshot: HashMap<String, String>,
        reason: String,
    ) -> BackupSaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(_) => {
                return BackupSaveResult {
                    ok: false,
                    file_path: None,
                    backup_dir: None,
                };
            }
        };
        self.save_backup_unlocked(snapshot, reason)
    }

    fn save_backup_unlocked(
        &self,
        snapshot: HashMap<String, String>,
        reason: String,
    ) -> BackupSaveResult {
        // Portable backups must not transfer device-local account records or sessions.
        let snapshot: HashMap<String, String> = snapshot
            .into_iter()
            .filter(|(key, _)| {
                key != "liv:local-accounts-v1"
                    && key != "liv:mock-auth-user"
                    && key != "liv:remembered-login-v1"
            })
            .collect();
        let backup_dir_str = match self.get_backup_dir() {
            Ok(directory) => directory,
            Err(_) => {
                return BackupSaveResult {
                    ok: false,
                    file_path: None,
                    backup_dir: None,
                };
            }
        };
        let backup_dir = PathBuf::from(&backup_dir_str);
        let now: DateTime<Utc> = Utc::now();
        let stamp = now.to_rfc3339().replace([':', '.'], "-");
        let safe_reason = match reason.as_str() {
            "shift_close" => "shift_close",
            "periodic" => "periodic",
            _ => "manual",
        };
        let file_name = format!("liv-backup-{}-{}.json", stamp, safe_reason);
        let file_path = backup_dir.join(file_name);

        let payload = BackupPayload {
            app: "LIV Cashier".to_string(),
            version: 1,
            reason: safe_reason.to_string(),
            created_at: now.to_rfc3339(),
            snapshot,
        };

        match self.atomic_write_json(&file_path, &payload) {
            Ok(()) => {
                // Never prune older backups until the new file can be read back and
                // its payload has been validated successfully.
                let verified = fs::read(&file_path)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<BackupPayload>(&bytes).ok())
                    .map(|saved| {
                        saved.app == payload.app
                            && saved.version == payload.version
                            && saved.reason == payload.reason
                            && saved.created_at == payload.created_at
                            && saved.snapshot == payload.snapshot
                    })
                    .unwrap_or(false);

                if !verified {
                    return BackupSaveResult {
                        ok: false,
                        file_path: None,
                        backup_dir: Some(backup_dir_str),
                    };
                }

                if self.prune_old_backups(&backup_dir).is_err() {
                    return BackupSaveResult {
                        ok: false,
                        file_path: Some(file_path.to_string_lossy().to_string()),
                        backup_dir: Some(backup_dir_str),
                    };
                }
                BackupSaveResult {
                    ok: true,
                    file_path: Some(file_path.to_string_lossy().to_string()),
                    backup_dir: Some(backup_dir_str),
                }
            }
            Err(_) => BackupSaveResult {
                ok: false,
                file_path: None,
                backup_dir: Some(backup_dir_str),
            },
        }
    }
    fn prune_old_backups(&self, backup_dir: &Path) -> std::io::Result<()> {
        let entries = fs::read_dir(backup_dir)?;
        let mut files: Vec<(PathBuf, SystemTime, String)> = Vec::new();

        for entry in entries {
            let entry = entry?;
            let path = entry.path();
            let Some(file_name) = path
                .file_name()
                .and_then(|name| name.to_str())
                .map(str::to_string)
            else {
                continue;
            };
            if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
                continue;
            }

            let metadata = entry.metadata()?;
            if !metadata.is_file() {
                continue;
            }
            let modified = metadata.modified()?;
            files.push((path, modified, file_name));
        }

        // Break ties deterministically using the timestamped backup file name.
        files.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| right.2.cmp(&left.2)));
        for (old_path, _, _) in files.into_iter().skip(MAX_BACKUPS_TO_KEEP) {
            fs::remove_file(old_path)?;
        }
        Ok(())
    }

    pub fn list_backups(&self) -> Result<Vec<BackupEntry>, String> {
        let _guard = self
            .io_lock
            .lock()
            .map_err(|_| "تعذر قفل مجلد النسخ الاحتياطي".to_string())?;

        let backup_dir = PathBuf::from(self.get_backup_dir()?);
        let entries = fs::read_dir(&backup_dir).map_err(|error| {
            format!(
                "تعذر قراءة مجلد النسخ الاحتياطي {}: {error}",
                backup_dir.display()
            )
        })?;

        let mut list = Vec::new();
        for entry in entries {
            let entry =
                entry.map_err(|error| format!("تعذر قراءة أحد ملفات النسخ الاحتياطي: {error}"))?;
            let path = entry.path();
            let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
                continue;
            }

            let metadata = entry.metadata().map_err(|error| {
                format!("تعذر فحص ملف النسخ الاحتياطي {}: {error}", path.display())
            })?;
            if !metadata.is_file() {
                continue;
            }
            let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            let created_at: DateTime<Utc> = modified.into();
            let reason = if file_name.contains("shift_close") {
                "shift_close"
            } else if file_name.contains("periodic") {
                "periodic"
            } else {
                "manual"
            }
            .to_string();

            list.push(BackupEntry {
                file_name: file_name.to_string(),
                file_path: path.to_string_lossy().to_string(),
                reason,
                created_at: created_at.to_rfc3339(),
                size_bytes: metadata.len(),
            });
        }

        list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(list)
    }

    pub fn restore_backup(&self, file_path: String) -> Option<HashMap<String, String>> {
        let target = PathBuf::from(&file_path).canonicalize().ok()?;
        let file_name = target.file_name()?.to_str()?;
        if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
            return None;
        }
        let configured_dir = PathBuf::from(self.get_backup_dir().ok()?)
            .canonicalize()
            .ok()?;
        if target.parent()? != configured_dir.as_path() {
            return None;
        }

        // Hold one storage lock from backup validation through safety-backup creation
        // and the SQLite restore transaction. No save can interleave in this window.
        let _guard = self.io_lock.lock().ok()?;
        let content = fs::read_to_string(&target).ok()?;
        let parsed = serde_json::from_str::<BackupPayload>(&content).ok()?;
        if parsed.app != "LIV Cashier" || parsed.version != 1 {
            return None;
        }
        let mut snapshot = parsed.snapshot;

        let current_snapshot = self.load_store_data_unlocked().ok()?;
        // Keep accounts already provisioned on this device. Portable backups are
        // account-free and must never replace local sign-in identities.
        snapshot.remove("liv:local-accounts-v1");
        if let Some(local_accounts) = current_snapshot.get("liv:local-accounts-v1") {
            snapshot.insert("liv:local-accounts-v1".to_string(), local_accounts.clone());
        }
        snapshot.remove("liv:mock-auth-user");
        snapshot.remove("liv:remembered-login-v1");

        let safety_backup =
            self.save_backup_unlocked(current_snapshot.clone(), "manual".to_string());
        if !safety_backup.ok {
            return None;
        }

        let saved = self.save_store_data_unlocked(snapshot.clone());
        if saved.ok {
            Some(snapshot)
        } else {
            None
        }
    }

    pub fn delete_backup(&self, file_path: String) -> bool {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(_) => return false,
        };

        let target = match PathBuf::from(file_path).canonicalize() {
            Ok(path) => path,
            Err(_) => return false,
        };
        let file_name = match target.file_name().and_then(|name| name.to_str()) {
            Some(name) => name,
            None => return false,
        };
        if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
            return false;
        }
        let configured_dir = match self.get_backup_dir().and_then(|directory| {
            PathBuf::from(directory)
                .canonicalize()
                .map_err(|error| error.to_string())
        }) {
            Ok(path) => path,
            Err(_) => return false,
        };
        if target.parent() != Some(configured_dir.as_path()) {
            return false;
        }
        target.is_file() && fs::remove_file(target).is_ok()
    }

    pub fn save_export_file(&self, file_name: String, content: String) -> BackupSaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(_) => {
                return BackupSaveResult {
                    ok: false,
                    file_path: None,
                    backup_dir: None,
                }
            }
        };

        let safe_name = Path::new(&file_name)
            .file_name()
            .and_then(|name| name.to_str())
            .filter(|name| !name.is_empty() && *name != "." && *name != "..")
            .unwrap_or("liv-export.txt");

        let backup_dir_str = match self.get_backup_dir() {
            Ok(directory) => directory,
            Err(_) => {
                return BackupSaveResult {
                    ok: false,
                    file_path: None,
                    backup_dir: None,
                };
            }
        };
        let backup_dir = PathBuf::from(&backup_dir_str);
        let file_path = backup_dir.join(safe_name);

        match self.atomic_write_bytes(&file_path, content.as_bytes()) {
            Ok(()) => BackupSaveResult {
                ok: true,
                file_path: Some(file_path.to_string_lossy().to_string()),
                backup_dir: Some(backup_dir_str),
            },
            Err(_) => BackupSaveResult {
                ok: false,
                file_path: None,
                backup_dir: Some(backup_dir_str),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_dir(label: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "liv-cashier-{label}-{}-{nonce}",
            std::process::id()
        ))
    }

    #[test]
    fn sqlite_store_round_trips_snapshot() {
        let dir = test_dir("sqlite-roundtrip");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let mut snapshot = HashMap::new();
        snapshot.insert("liv:test-key".to_string(), "{\"value\":7}".to_string());

        assert!(manager.save_store_data(snapshot.clone()).ok);
        assert_eq!(
            manager.load_store_data().expect("read should succeed"),
            snapshot
        );

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn backup_retention_keeps_only_ten_verified_files() {
        let dir = test_dir("backup-retention");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let mut snapshot = HashMap::new();
        snapshot.insert("liv:test-key".to_string(), "value".to_string());

        for _ in 0..12 {
            let result = manager.save_backup(snapshot.clone(), "manual".to_string());
            assert!(result.ok, "backup should be created and verified");
            thread::sleep(Duration::from_millis(2));
        }

        assert_eq!(
            manager
                .list_backups()
                .expect("backup list should load")
                .len(),
            MAX_BACKUPS_TO_KEEP
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn backup_pruning_reports_a_directory_read_error() {
        let dir = test_dir("backup-prune-error");
        fs::create_dir_all(&dir).expect("test directory should be created");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let file_path = dir.join("not-a-directory");
        fs::write(&file_path, "file").expect("blocking file should be created");

        assert!(manager.prune_old_backups(&file_path).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn startup_recovery_restores_previous_config_when_target_is_missing() {
        let dir = test_dir("atomic-recovery-missing-target");
        fs::create_dir_all(&dir).expect("test directory should be created");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let target = dir.join("desktop-config.json");
        let rollback = dir.join("desktop-config.json.12345.rollback");
        fs::write(&rollback, r#"{"backupDir":"previous"}"#).expect("rollback should be created");

        manager
            .recover_atomic_files(&dir)
            .expect("recovery should restore the previous target");

        assert_eq!(
            fs::read_to_string(&target).expect("restored target should be readable"),
            r#"{"backupDir":"previous"}"#
        );
        assert!(!rollback.exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn startup_recovery_never_overwrites_an_existing_target() {
        let dir = test_dir("atomic-recovery-existing-target");
        fs::create_dir_all(&dir).expect("test directory should be created");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let target = dir.join("desktop-config.json");
        let rollback = dir.join("desktop-config.json.12345.rollback");
        fs::write(&target, r#"{"backupDir":"current"}"#).expect("current target should be written");
        fs::write(&rollback, r#"{"backupDir":"previous"}"#).expect("rollback should be created");

        manager
            .recover_atomic_files(&dir)
            .expect("recovery should leave the current target untouched");

        assert_eq!(
            fs::read_to_string(&target).expect("target should remain readable"),
            r#"{"backupDir":"current"}"#
        );
        assert!(rollback.exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn unavailable_external_backup_directory_does_not_block_primary_database_startup() {
        let dir = test_dir("backup-drive-disconnected");
        let data_dir = dir.join("data");
        fs::create_dir_all(&data_dir).expect("data directory should be created");
        let blocked_path = dir.join("external-drive-is-unavailable");
        fs::write(&blocked_path, "not a directory").expect("blocking file should be created");
        fs::write(
            dir.join("desktop-config.json"),
            serde_json::to_vec(&DesktopConfig {
                backup_dir: Some(blocked_path.to_string_lossy().to_string()),
            })
            .expect("backup config should serialize"),
        )
        .expect("backup config should be written");

        let manager = DesktopStorageManager::new(dir.clone())
            .expect("primary database startup should not depend on external backup media");
        let mut snapshot = HashMap::new();
        snapshot.insert(
            "liv:startup-test".to_string(),
            "database-available".to_string(),
        );
        assert!(manager.save_store_data(snapshot.clone()).ok);
        assert_eq!(
            manager
                .load_store_data()
                .expect("primary database should load"),
            snapshot
        );
        assert!(manager.get_backup_dir().is_err());
        assert!(manager.list_backups().is_err());

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn inaccessible_configured_backup_directory_returns_an_error() {
        let dir = test_dir("backup-dir-unavailable");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let blocked_path = dir.join("backup-path-is-a-file");
        fs::write(&blocked_path, "not a directory").expect("blocking file should be created");

        manager
            .atomic_write_json(
                &manager.config_file,
                &DesktopConfig {
                    backup_dir: Some(blocked_path.to_string_lossy().to_string()),
                },
            )
            .expect("backup config should be written");

        assert!(manager.get_backup_dir().is_err());
        assert!(manager.list_backups().is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn restoring_a_backup_first_preserves_the_current_database() {
        let dir = test_dir("restore-safety-backup");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");

        let mut current = HashMap::new();
        current.insert("liv:test-key".to_string(), "current".to_string());
        assert!(manager.save_store_data(current.clone()).ok);

        let mut restore_snapshot = HashMap::new();
        restore_snapshot.insert("liv:test-key".to_string(), "restored".to_string());
        let backup = manager.save_backup(restore_snapshot.clone(), "manual".to_string());
        assert!(backup.ok);
        let backup_path = backup.file_path.expect("backup path should be returned");
        let restored_backup_name = Path::new(&backup_path)
            .file_name()
            .and_then(|name| name.to_str())
            .expect("backup file name should be valid")
            .to_string();

        assert_eq!(
            manager.restore_backup(backup_path),
            Some(restore_snapshot.clone())
        );
        assert_eq!(
            manager
                .load_store_data()
                .expect("restored database should load"),
            restore_snapshot
        );

        let backups = manager.list_backups().expect("backup list should load");
        assert_eq!(backups.len(), 2);
        let safety_backup = backups
            .iter()
            .find(|entry| entry.file_name != restored_backup_name);
        assert!(
            safety_backup.is_some(),
            "current data should have a safety backup"
        );
        let safety_content = fs::read_to_string(
            safety_backup
                .expect("safety backup should be present")
                .file_path
                .as_str(),
        )
        .expect("safety backup should be readable");
        let safety_payload: BackupPayload =
            serde_json::from_str(&safety_content).expect("safety backup should be valid");
        assert_eq!(safety_payload.snapshot, current);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn portable_backup_excludes_device_accounts_and_restore_keeps_current_accounts() {
        let dir = test_dir("backup-device-accounts");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");

        let mut current = HashMap::new();
        current.insert("liv:business-data".to_string(), "current".to_string());
        current.insert(
            "liv:local-accounts-v1".to_string(),
            "device-owner-hash".to_string(),
        );
        current.insert("liv:mock-auth-user".to_string(), "old-session".to_string());
        current.insert(
            "liv:remembered-login-v1".to_string(),
            "remembered-email".to_string(),
        );
        assert!(manager.save_store_data(current).ok);

        let mut portable = HashMap::new();
        portable.insert("liv:business-data".to_string(), "portable".to_string());
        let backup = manager.save_backup(portable, "manual".to_string());
        assert!(backup.ok);
        let backup_path = backup.file_path.expect("backup path should be returned");
        let contents = fs::read_to_string(&backup_path).expect("backup should be readable");
        let payload: BackupPayload =
            serde_json::from_str(&contents).expect("backup payload should be valid");
        assert_eq!(
            payload
                .snapshot
                .get("liv:business-data")
                .map(String::as_str),
            Some("portable")
        );
        assert!(!payload.snapshot.contains_key("liv:local-accounts-v1"));
        assert!(!payload.snapshot.contains_key("liv:mock-auth-user"));
        assert!(!payload.snapshot.contains_key("liv:remembered-login-v1"));

        let restored = manager
            .restore_backup(backup_path)
            .expect("backup should restore successfully");
        assert_eq!(
            restored.get("liv:local-accounts-v1").map(String::as_str),
            Some("device-owner-hash")
        );
        assert!(!restored.contains_key("liv:mock-auth-user"));
        assert!(!restored.contains_key("liv:remembered-login-v1"));
        assert_eq!(
            manager
                .load_store_data()
                .expect("restored database should load"),
            restored
        );

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn backup_delete_rejects_files_outside_the_configured_directory() {
        let dir = test_dir("backup-delete-guard");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let outside = dir.join("liv-backup-outside-manual.json");
        fs::write(&outside, "{}").expect("outside test file should be created");

        assert!(!manager.delete_backup(outside.to_string_lossy().to_string()));
        assert!(outside.exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn atomic_json_write_replaces_existing_file_with_valid_json() {
        let dir = test_dir("atomic-write");
        fs::create_dir_all(&dir).expect("test directory should be created");
        let manager = DesktopStorageManager::new(dir.clone()).expect("storage should initialize");
        let target = dir.join("config.json");
        fs::write(&target, "{\"old\":true}").expect("old file should be written");

        manager
            .atomic_write_json(&target, &serde_json::json!({"new": true}))
            .expect("replacement should succeed");
        let parsed: serde_json::Value =
            serde_json::from_slice(&fs::read(&target).expect("target should remain readable"))
                .expect("replacement should be valid JSON");
        assert_eq!(parsed["new"], true);

        let _ = fs::remove_dir_all(dir);
    }
}
