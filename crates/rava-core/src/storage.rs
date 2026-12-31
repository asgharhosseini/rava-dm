use crate::{make_download, AddRequest, Download, Settings, Status};
use anyhow::{bail, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};

pub fn data_directory() -> Result<PathBuf> {
    if let Some(path) = std::env::var_os("RAVA_DATA_DIR") {
        return Ok(PathBuf::from(path));
    }
    directories::ProjectDirs::from("io", "asgharhosseini", "Rava")
        .map(|p| p.data_local_dir().to_path_buf())
        .context("Cannot find the app data directory")
}

pub struct Store {
    pub(crate) connection: Mutex<Connection>,
    pub root: PathBuf,
}

impl Store {
    pub fn open(root: &Path) -> Result<Self> {
        std::fs::create_dir_all(root)?;
        let connection = Connection::open(root.join("rava.db"))?;
        connection.busy_timeout(std::time::Duration::from_secs(10))?;
        let version: u32 = connection.pragma_query_value(None, "user_version", |r| r.get(0))?;
        if version > 1 {
            bail!("This database belongs to a newer Rava version");
        }
        connection.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS downloads (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS intake (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS completion_notices (id TEXT PRIMARY KEY);
            PRAGMA user_version=1;")?;
        Ok(Self {
            connection: Mutex::new(connection),
            root: root.to_path_buf(),
        })
    }

    pub fn list(&self) -> Result<Vec<Download>> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let mut stmt = conn.prepare("SELECT payload FROM downloads ORDER BY rowid")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.map(|r| Ok(serde_json::from_str(&r?)?)).collect()
    }

    pub fn save(&self, job: &Download) -> Result<()> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        conn.execute("INSERT INTO downloads(id,payload) VALUES (?1,?2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
            params![job.id, serde_json::to_string(job)?])?;
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        self.delete_many(&[id.to_string()])
    }

    pub(crate) fn delete_many(&self, ids: &[String]) -> Result<()> {
        let mut conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx = conn.transaction()?;
        for id in ids {
            tx.execute("DELETE FROM completion_notices WHERE id=?1", [id])?;
            tx.execute("DELETE FROM downloads WHERE id=?1", [id])?;
        }
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn save_many(&self, jobs: &[Download]) -> Result<()> {
        let mut conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx = conn.transaction()?;
        for job in jobs {
            tx.execute(
                "UPDATE downloads SET payload=?1 WHERE id=?2",
                params![serde_json::to_string(job)?, job.id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn update_settings(&self, edit: impl FnOnce(&mut Settings)) -> Result<()> {
        let mut conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx = conn.transaction()?;
        let json: Option<String> = tx
            .query_row("SELECT payload FROM settings WHERE id=1", [], |row| {
                row.get(0)
            })
            .optional()?;
        let mut settings: Settings = json
            .map(|s| serde_json::from_str(&s))
            .transpose()?
            .unwrap_or_default();
        edit(&mut settings);
        settings.validate()?;
        if !settings.show_completion_dialogs {
            tx.execute("DELETE FROM completion_notices", [])?;
        }
        tx.execute("INSERT INTO settings(id,payload) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", [serde_json::to_string(&settings)?])?;
        tx.commit()?;
        Ok(())
    }

    pub fn settings(&self) -> Result<Settings> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let mut stmt = conn.prepare("SELECT payload FROM settings WHERE id=1")?;
        let mut rows = stmt.query([])?;
        match rows.next()? {
            Some(row) => Ok(serde_json::from_str(&row.get::<_, String>(0)?)?),
            None => Ok(Settings::default()),
        }
    }

    pub fn save_settings(&self, settings: &Settings) -> Result<()> {
        self.update_settings(|current| *current = settings.clone())
    }

    pub(crate) fn save_result(&self, job: &Download) -> Result<()> {
        let mut conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx = conn.transaction()?;
        tx.execute(
            "UPDATE downloads SET payload=?1 WHERE id=?2",
            params![serde_json::to_string(job)?, job.id],
        )?;
        let settings = read_settings(&tx)?;
        if job.status == Status::Completed && settings.show_completion_dialogs {
            tx.execute(
                "INSERT OR IGNORE INTO completion_notices(id) VALUES(?1)",
                [&job.id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn pending_completions(&self) -> Result<Vec<String>> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let mut query = conn.prepare(
            "SELECT n.id FROM completion_notices n JOIN downloads d ON d.id=n.id ORDER BY n.rowid",
        )?;
        let values = query
            .query_map([], |row| row.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(values)
    }

    pub fn acknowledge_completion(&self, id: &str, disable: bool) -> Result<()> {
        let mut conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx = conn.transaction()?;
        if disable {
            let mut settings = read_settings(&tx)?;
            settings.show_completion_dialogs = false;
            tx.execute(
                "UPDATE settings SET payload=?1 WHERE id=1",
                [serde_json::to_string(&settings)?],
            )?;
            // Settings might not have been saved in a fresh installation yet.
            tx.execute(
                "INSERT OR IGNORE INTO settings(id,payload) VALUES(1,?1)",
                [serde_json::to_string(&settings)?],
            )?;
            tx.execute("DELETE FROM completion_notices", [])?;
        } else {
            tx.execute("DELETE FROM completion_notices WHERE id=?1", [id])?;
        }
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn clear_completion_notices(&self) -> Result<()> {
        self.connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?
            .execute("DELETE FROM completion_notices", [])?;
        Ok(())
    }

    /// Durable intake shared by the CLI and the native messaging host.
    pub fn enqueue(&self, request: AddRequest) -> Result<Download> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx =
            rusqlite::Transaction::new_unchecked(&conn, rusqlite::TransactionBehavior::Immediate)?;
        let settings = read_settings(&tx)?;
        let job = enqueue_in(&tx, request, &settings)?;
        tx.commit()?;
        Ok(job)
    }
}

pub(crate) fn read_settings(conn: &Connection) -> Result<Settings> {
    let json: Option<String> = conn
        .query_row("SELECT payload FROM settings WHERE id=1", [], |row| {
            row.get(0)
        })
        .optional()?;
    Ok(json
        .map(|s| serde_json::from_str(&s))
        .transpose()?
        .unwrap_or_default())
}

pub(crate) fn enqueue_in(
    conn: &Connection,
    request: AddRequest,
    settings: &Settings,
) -> Result<Download> {
    let mut job = make_download(request, settings)?;
    let mut catalog = read_settings(conn)?;
    if let Some(existing) = catalog
        .saved_queues
        .iter()
        .find(|q| q.to_lowercase() == job.queue.to_lowercase())
    {
        job.queue = existing.clone();
    } else {
        if catalog.saved_queues.len() >= 1000 {
            bail!("The queue limit has been reached");
        }
        catalog.saved_queues.push(job.queue.clone());
        catalog.validate()?;
        conn.execute("INSERT INTO settings(id,payload) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", [serde_json::to_string(&catalog)?])?;
    }
    let mut stmt = conn.prepare("SELECT payload FROM downloads")?;
    let existing: Vec<Download> = stmt
        .query_map([], |r| r.get::<_, String>(0))?
        .map(|v| Ok(serde_json::from_str(&v?)?))
        .collect::<Result<_>>()?;
    drop(stmt);
    if existing
        .iter()
        .any(|d| d.url == job.url && d.directory == job.directory && d.status != Status::Completed)
    {
        bail!("This URL is already in your downloads");
    }
    let original = job.filename.clone();
    let path = Path::new(&original);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("download");
    let suffix = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| format!(".{s}"))
        .unwrap_or_default();
    for n in 0..10000 {
        if n > 0 {
            job.filename = format!("{stem} ({n}){suffix}");
        }
        if !job.directory.join(&job.filename).exists()
            && !existing
                .iter()
                .any(|d| d.directory == job.directory && d.filename == job.filename)
        {
            break;
        }
        if n == 9999 {
            bail!("Cannot find an available filename");
        }
    }
    conn.execute(
        "INSERT INTO downloads(id,payload) VALUES(?1,?2)",
        params![job.id, serde_json::to_string(&job)?],
    )?;
    Ok(job)
}
