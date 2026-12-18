use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_BACKUPS_TO_KEEP: usize = 50;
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
        let config_file = data_dir.join("desktop-config.json");
        fs::create_dir_all(&data_dir).map_err(|error| error.to_string())?;

        let manager = Self {
            data_dir,
            db_file,
            legacy_store_file,
            config_file,
            io_lock: Mutex::new(()),
        };

        manager.init_and_migrate_db()?;
        Ok(manager)
    }

    fn open_db(&self) -> rusqlite::Result<Connection> {
        let conn = Connection::open(&self.db_file)?;
        conn.busy_timeout(Duration::from_millis(5000))?;
        let _ = conn.execute_batch(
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
        let _guard = self.io_lock.lock().map_err(|_| "IO lock poisoned".to_string())?;
        let mut conn = self.open_db().map_err(|e| e.to_string())?;

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM kv_store", [], |row| row.get(0))
            .map_err(|error| error.to_string())?;

        if count == 0 && self.legacy_store_file.exists() {
            let raw = fs::read_to_string(&self.legacy_store_file)
                .map_err(|error| format!("Failed to read legacy local store: {}", error))?;
            let snapshot = serde_json::from_str::<HashMap<String, String>>(&raw)
                .map_err(|error| format!("Legacy local store is invalid JSON: {}", error))?;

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
            }

            // Keep the legacy file as a recoverable copy only after it has been parsed safely.
            let migrated_path = self.data_dir.join("store-data.json.migrated");
            if !migrated_path.exists() {
                fs::rename(&self.legacy_store_file, migrated_path)
                    .map_err(|error| error.to_string())?;
            }
        }

        Ok(())
    }

    /// Windows-safe atomic JSON write (used for desktop-config.json and backup files).
    fn atomic_write_json<T: Serialize>(&self, file_path: &Path, payload: &T) -> std::io::Result<()> {
        if let Some(parent) = file_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let tmp_name = format!(
            "{}.{}.tmp",
            file_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("data.json"),
            nanos
        );
        let tmp_path = file_path.with_file_name(tmp_name);

        let serialized = serde_json::to_vec_pretty(payload)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;

        {
            let mut file = File::create(&tmp_path)?;
            file.write_all(&serialized)?;
            let _ = file.sync_all();
        }

        let mut last_err = None;
        for attempt in 0..5 {
            match fs::rename(&tmp_path, file_path) {
                Ok(()) => return Ok(()),
                Err(err) => {
                    if file_path.exists() {
                        let _ = fs::remove_file(file_path);
                        if fs::rename(&tmp_path, file_path).is_ok() {
                            return Ok(());
                        }
                    }
                    last_err = Some(err);
                    thread::sleep(Duration::from_millis(40 * (attempt + 1)));
                }
            }
        }

        let _ = fs::remove_file(&tmp_path);
        Err(last_err.unwrap_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::Other, "Atomic rename failed")
        }))
    }

    pub fn get_backup_dir(&self) -> String {
        if let Ok(content) = fs::read_to_string(&self.config_file) {
            if let Ok(cfg) = serde_json::from_str::<DesktopConfig>(&content) {
                if let Some(dir) = cfg.backup_dir {
                    let path = PathBuf::from(&dir);
                    if fs::create_dir_all(&path).is_ok() {
                        return dir;
                    }
                }
            }
        }

        let default_dir = self
            .data_dir
            .parent()
            .unwrap_or(&self.data_dir)
            .join(BACKUP_FOLDER_NAME);
        let _ = fs::create_dir_all(&default_dir);
        default_dir.to_string_lossy().to_string()
    }

    pub fn set_backup_dir(&self, dir_path: String) -> Result<String, String> {
        let _guard = self.io_lock.lock().map_err(|_| "IO lock poisoned".to_string())?;
        let base = PathBuf::from(&dir_path);
        let resolved = if base
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s == BACKUP_FOLDER_NAME)
            .unwrap_or(false)
        {
            base
        } else {
            base.join(BACKUP_FOLDER_NAME)
        };

        fs::create_dir_all(&resolved).map_err(|e| e.to_string())?;
        let resolved_str = resolved.to_string_lossy().to_string();
        let cfg = DesktopConfig {
            backup_dir: Some(resolved_str.clone()),
        };
        self.atomic_write_json(&self.config_file, &cfg)
            .map_err(|e| e.to_string())?;
        Ok(resolved_str)
    }

    pub fn load_store_data(&self) -> Result<Option<HashMap<String, String>>, String> {
        let _guard = self
            .io_lock
            .lock()
            .map_err(|_| "Storage lock is unavailable".to_string())?;
        let conn = self.open_db().map_err(|error| error.to_string())?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM kv_store")
            .map_err(|error| error.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let key: String = row.get(0)?;
                let value: String = row.get(1)?;
                Ok((key, value))
            })
            .map_err(|error| error.to_string())?;

        let mut map = HashMap::new();
        for row in rows {
            let (key, value) = row.map_err(|error| error.to_string())?;
            map.insert(key, value);
        }

        Ok(if map.is_empty() { None } else { Some(map) })
    }

    /// Writes only changed/added keys and removes deleted keys inside one atomic SQLite transaction.
    pub fn save_store_data(&self, snapshot: HashMap<String, String>) -> SaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(g) => g,
            Err(_) => return SaveResult { ok: false },
        };

        let result = (|| -> rusqlite::Result<()> {
            let mut conn = self.open_db()?;
            let existing_count: i64 =
                conn.query_row("SELECT COUNT(*) FROM kv_store", [], |row| row.get(0))?;
            if snapshot.is_empty() && existing_count > 0 {
                // An empty renderer snapshot must never erase an established local database.
                return Err(rusqlite::Error::InvalidQuery);
            }

            let now = Utc::now().to_rfc3339();
            let tx = conn.transaction()?;

            // Remove keys that are no longer present in the snapshot.
            let existing_keys: Vec<String> = {
                let mut stmt = tx.prepare("SELECT key FROM kv_store")?;
                let keys = stmt
                    .query_map([], |row| row.get::<_, String>(0))?
                    .flatten()
                    .collect();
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

    pub fn save_backup(&self, snapshot: HashMap<String, String>, reason: String) -> BackupSaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(g) => g,
            Err(_) => {
                return BackupSaveResult {
                    ok: false,
                    file_path: None,
                    backup_dir: None,
                }
            }
        };

        let backup_dir_str = self.get_backup_dir();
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
                self.prune_old_backups(&backup_dir);
                BackupSaveResult {
                    ok: true,
                    file_path: Some(file_path.to_string_lossy().to_string()),
                    backup_dir: Some(backup_dir_str),
                }
            }
            Err(_) => BackupSaveResult {
                ok: false,
                file_path: None,
                backup_dir: None,
            },
        }
    }

    fn prune_old_backups(&self, backup_dir: &Path) {
        let entries = match fs::read_dir(backup_dir) {
            Ok(e) => e,
            Err(_) => return,
        };

        let mut files: Vec<(PathBuf, SystemTime)> = entries
            .flatten()
            .filter_map(|entry| {
                let path = entry.path();
                let name = path.file_name()?.to_str()?;
                if !(name.starts_with("liv-backup-") && name.ends_with(".json")) {
                    return None;
                }
                let modified = entry.metadata().ok()?.modified().ok()?;
                Some((path, modified))
            })
            .collect();

        files.sort_by(|a, b| b.1.cmp(&a.1));

        for (extra_path, _) in files.into_iter().skip(MAX_BACKUPS_TO_KEEP) {
            let _ = fs::remove_file(extra_path);
        }
    }

    pub fn list_backups(&self) -> Vec<BackupEntry> {
        let _guard = match self.io_lock.lock() {
            Ok(g) => g,
            Err(_) => return vec![],
        };

        let backup_dir = PathBuf::from(self.get_backup_dir());
        let entries = match fs::read_dir(&backup_dir) {
            Ok(e) => e,
            Err(_) => return vec![],
        };

        let mut list: Vec<BackupEntry> = entries
            .flatten()
            .filter_map(|entry| {
                let path = entry.path();
                let file_name = path.file_name()?.to_str()?.to_string();
                if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
                    return None;
                }
                let metadata = entry.metadata().ok()?;
                let modified = metadata.modified().ok().unwrap_or(SystemTime::UNIX_EPOCH);
                let created_at: DateTime<Utc> = modified.into();
                let reason = if file_name.contains("shift_close") {
                    "shift_close"
                } else if file_name.contains("periodic") {
                    "periodic"
                } else {
                    "manual"
                }
                .to_string();

                Some(BackupEntry {
                    file_name,
                    file_path: path.to_string_lossy().to_string(),
                    reason,
                    created_at: created_at.to_rfc3339(),
                    size_bytes: metadata.len(),
                })
            })
            .collect();

        list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        list
    }

    /// Resolves a backup path only when it is a regular file directly inside the
    /// currently configured backup directory. Canonicalization blocks traversal and
    /// symlink escapes from delete/restore commands exposed to the WebView.
    fn resolve_backup_file(&self, file_path: &str) -> Option<PathBuf> {
        let backup_dir = PathBuf::from(self.get_backup_dir()).canonicalize().ok()?;
        let target = PathBuf::from(file_path).canonicalize().ok()?;
        let file_name = target.file_name()?.to_str()?;
        if target.parent()? != backup_dir.as_path()
            || !file_name.starts_with("liv-backup-")
            || !file_name.ends_with(".json")
            || !fs::metadata(&target).ok()?.is_file()
        {
            return None;
        }
        Some(target)
    }

    pub fn restore_backup(&self, file_path: String) -> Option<HashMap<String, String>> {
        let snapshot = {
            let _guard = self.io_lock.lock().ok()?;
            let target = self.resolve_backup_file(&file_path)?;
            let content = fs::read_to_string(target).ok()?;
            let parsed = serde_json::from_str::<BackupPayload>(&content).ok()?;
            parsed.snapshot
        };
        let saved = self.save_store_data(snapshot.clone());
        if saved.ok {
            Some(snapshot)
        } else {
            None
        }
    }

    pub fn delete_backup(&self, file_path: String) -> bool {
        let _guard = match self.io_lock.lock() {
            Ok(g) => g,
            Err(_) => return false,
        };

        let target = match self.resolve_backup_file(&file_path) {
            Some(path) => path,
            None => return false,
        };
        fs::remove_file(target).is_ok()
    }

    pub fn save_export_file(&self, file_name: String, content: String) -> BackupSaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(g) => g,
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
            .and_then(|n| n.to_str())
            .filter(|n| !n.is_empty())
            .unwrap_or("liv-export.txt");

        let backup_dir_str = self.get_backup_dir();
        let backup_dir = PathBuf::from(&backup_dir_str);
        let _ = fs::create_dir_all(&backup_dir);
        let file_path = backup_dir.join(safe_name);

        match fs::write(&file_path, content.as_bytes()) {
            Ok(()) => BackupSaveResult {
                ok: true,
                file_path: Some(file_path.to_string_lossy().to_string()),
                backup_dir: Some(backup_dir_str),
            },
            Err(_) => BackupSaveResult {
                ok: false,
                file_path: None,
                backup_dir: None,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_manager() -> (DesktopStorageManager, PathBuf) {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "liv-cashier-storage-test-{}-{}",
            std::process::id(),
            unique
        ));
        fs::create_dir_all(&root).expect("create temporary storage directory");
        (
            DesktopStorageManager::new(root.clone()).expect("initialize temporary local storage"),
            root,
        )
    }

    #[test]
    fn sqlite_store_round_trips_and_deletes_removed_keys_atomically() {
        let (manager, root) = test_manager();
        let mut snapshot = HashMap::new();
        snapshot.insert("liv:products".to_string(), "[1,2,3]".to_string());
        snapshot.insert("liv:profile".to_string(), "{\"name\":\"shop\"}".to_string());

        assert!(manager.save_store_data(snapshot.clone()).ok);
        assert_eq!(manager.load_store_data().unwrap(), Some(snapshot.clone()));

        snapshot.remove("liv:products");
        assert!(manager.save_store_data(snapshot.clone()).ok);
        assert_eq!(manager.load_store_data().unwrap(), Some(snapshot.clone()));

        assert!(!manager.save_store_data(HashMap::new()).ok);
        assert_eq!(manager.load_store_data().unwrap(), Some(snapshot));

        let empty_root = root.join("empty-store");
        let empty_manager =
            DesktopStorageManager::new(empty_root).expect("initialize empty store");
        assert!(empty_manager.save_store_data(HashMap::new()).ok);
        assert_eq!(empty_manager.load_store_data().unwrap(), None);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn invalid_legacy_store_blocks_startup_instead_of_silently_resetting_data() {
        let root = std::env::temp_dir().join(format!(
            "liv-cashier-invalid-legacy-{}",
            std::process::id()
        ));
        let data_dir = root.join("data");
        fs::create_dir_all(&data_dir).expect("create legacy data directory");
        fs::write(data_dir.join("store-data.json"), "{not-valid-json")
            .expect("write invalid legacy data");

        let result = DesktopStorageManager::new(root.clone());
        assert!(result.is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn backup_restore_recovers_the_previous_local_database_snapshot() {
        let (manager, root) = test_manager();
        let original = HashMap::from([
            ("liv:products".to_string(), "[{\"id\":\"p1\"}]".to_string()),
            ("liv:invoice".to_string(), "{\"invoiceNo\":17}".to_string()),
        ]);
        assert!(manager.save_store_data(original.clone()).ok);

        let backup = manager.save_backup(original.clone(), "manual".to_string());
        assert!(backup.ok);
        let backup_path = backup.file_path.expect("backup file path");

        let changed = HashMap::from([("liv:products".to_string(), "[]".to_string())]);
        assert!(manager.save_store_data(changed).ok);

        let restored = manager
            .restore_backup(backup_path)
            .expect("restore a backup from the configured backup directory");
        assert_eq!(restored, original);
        assert_eq!(manager.load_store_data().unwrap(), Some(original));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn backup_restore_and_delete_reject_files_outside_the_backup_directory() {
        let (manager, root) = test_manager();
        let outside_file = root.join("not-a-backup.json");
        fs::write(&outside_file, "{\"snapshot\":{}}").expect("write outside test file");
        let outside_path = outside_file.to_string_lossy().to_string();

        assert!(manager.restore_backup(outside_path.clone()).is_none());
        assert!(!manager.delete_backup(outside_path));

        let _ = fs::remove_dir_all(root);
    }
}
