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
        fs::create_dir_all(&data_dir).map_err(|e| format!("تعذر إنشاء مجلد بيانات التطبيق: {e}"))?;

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

    pub fn load_store_data(&self) -> Result<HashMap<String, String>, String> {
        let _guard = self.io_lock.lock().map_err(|_| "تعذر قفل قاعدة البيانات للقراءة".to_string())?;
        let conn = self.open_db().map_err(|e| format!("تعذر فتح قاعدة بيانات التطبيق: {e}"))?;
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
            let (key, value) = row.map_err(|e| format!("بيانات قاعدة البيانات غير قابلة للقراءة: {e}"))?;
            map.insert(key, value);
        }
        Ok(map)
    }

    /// Writes only changed/added keys and removes deleted keys inside one atomic SQLite transaction.
    pub fn save_store_data(&self, snapshot: HashMap<String, String>) -> SaveResult {
        let _guard = match self.io_lock.lock() {
            Ok(g) => g,
            Err(_) => return SaveResult { ok: false },
        };

        let result = (|| -> rusqlite::Result<()> {
            let mut conn = self.open_db()?;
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
                backup_dir: Some(backup_dir_str),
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

    pub fn restore_backup(&self, file_path: String) -> Option<HashMap<String, String>> {
        let target = PathBuf::from(&file_path).canonicalize().ok()?;
        let file_name = target.file_name()?.to_str()?;
        if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
            return None;
        }
        let configured_dir = PathBuf::from(self.get_backup_dir()).canonicalize().ok()?;
        if target.parent()? != configured_dir.as_path() {
            return None;
        }
        let snapshot = {
            let _guard = self.io_lock.lock().ok()?;
            let content = fs::read_to_string(&target).ok()?;
            let parsed = serde_json::from_str::<BackupPayload>(&content).ok()?;
            if parsed.app != "LIV Cashier" || parsed.version != 1 {
                return None;
            }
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

        let target = PathBuf::from(&file_path);
        let file_name = match target.file_name().and_then(|n| n.to_str()) {
            Some(name) => name,
            None => return false,
        };
        if !(file_name.starts_with("liv-backup-") && file_name.ends_with(".json")) {
            return false;
        }
        fs::remove_file(&target).is_ok()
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
