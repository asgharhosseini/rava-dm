use crate::{
    make_download, now, safe_filename, validate_url, AddRequest, Download, Settings, Store,
};
use anyhow::{bail, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{path::Path, time::Duration};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum IntakeState {
    Awaiting,
    Ready,
    Committed,
    Activated,
    Declined,
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Intake {
    pub id: String,
    pub request: AddRequest,
    pub capture: bool,
    pub state: IntakeState,
    pub created_at: u64,
    pub expires_at: u64,
    pub download_id: Option<String>,
    pub remember: bool,
    #[serde(default)]
    pub queue_redirects: Vec<String>,
}

fn read(conn: &Connection, id: &str) -> Result<Intake> {
    let data: String = conn
        .query_row("SELECT payload FROM intake WHERE id=?1", [id], |r| r.get(0))
        .optional()?
        .context("Download request not found")?;
    Ok(serde_json::from_str(&data)?)
}
fn save(conn: &Connection, item: &Intake) -> Result<()> {
    conn.execute("INSERT INTO intake(id,payload) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", params![item.id, serde_json::to_string(item)?])?;
    Ok(())
}
fn settings(conn: &Connection) -> Result<Settings> {
    let data: Option<String> = conn
        .query_row("SELECT payload FROM settings WHERE id=1", [], |r| r.get(0))
        .optional()?;
    data.map(|s| serde_json::from_str(&s).map_err(Into::into))
        .unwrap_or_else(|| Ok(Settings::default()))
}
fn activate(conn: &Connection, item: &mut Intake) -> Result<Download> {
    let mut config = settings(conn)?;
    let expected = make_download(item.request.clone(), &config)?;
    let job = crate::storage::enqueue_in(conn, item.request.clone(), &config)?;
    if job.filename != expected.filename {
        bail!("This filename was reserved by another download. Choose another filename.");
    }
    if item.remember {
        config.last_download_dir = Some(job.directory.clone());
    }
    config.last_queue = job.queue.clone();
    if !config.saved_queues.contains(&job.queue) && config.saved_queues.len() < 1000 {
        config.saved_queues.push(job.queue.clone());
    }
    config.validate()?;
    conn.execute("INSERT INTO settings(id,payload) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", [serde_json::to_string(&config)?])?;
    item.state = IntakeState::Activated;
    item.download_id = Some(job.id.clone());
    Ok(job)
}

impl Store {
    pub fn prepare_intake(&self, request: AddRequest, capture: bool) -> Result<Intake> {
        make_download(request.clone(), &self.settings()?)?;
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx =
            rusqlite::Transaction::new_unchecked(&conn, rusqlite::TransactionBehavior::Immediate)?;
        let mut stmt = tx.prepare("SELECT payload FROM intake")?;
        let entries = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);
        let mut waiting = 0;
        for data in entries {
            let mut item: Intake = serde_json::from_str(&data)?;
            if matches!(item.state, IntakeState::Awaiting | IntakeState::Ready)
                && item.expires_at <= now()
            {
                item.state = IntakeState::Expired;
                save(&tx, &item)?;
            }
            if matches!(
                item.state,
                IntakeState::Awaiting | IntakeState::Ready | IntakeState::Committed
            ) {
                waiting += 1;
                if item.request.url == request.url {
                    bail!("This link is already waiting for confirmation");
                }
            } else if item.created_at.saturating_add(7 * 24 * 3600) < now() {
                tx.execute("DELETE FROM intake WHERE id=?1", [&item.id])?;
            }
        }
        if waiting >= 100 {
            bail!("Review pending downloads before adding more links");
        }
        let item = Intake {
            id: uuid::Uuid::new_v4().to_string(),
            request,
            capture,
            state: IntakeState::Awaiting,
            created_at: now(),
            expires_at: now() + if capture { 120 } else { 24 * 3600 },
            download_id: None,
            remember: false,
            queue_redirects: Vec::new(),
        };
        save(&tx, &item)?;
        tx.commit()?;
        Ok(item)
    }

    pub fn intake_status(&self, id: &str) -> Result<Intake> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let mut item = read(&conn, id)?;
        if matches!(item.state, IntakeState::Awaiting | IntakeState::Ready)
            && item.expires_at <= now()
        {
            item.state = IntakeState::Expired;
            save(&conn, &item)?;
        }
        Ok(item)
    }

    pub fn pending_intakes(&self) -> Result<Vec<Intake>> {
        let ids = {
            let conn = self
                .connection
                .lock()
                .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
            let mut stmt = conn.prepare("SELECT id FROM intake ORDER BY rowid")?;
            let ids = stmt
                .query_map([], |r| r.get::<_, String>(0))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            ids
        };
        let mut result = Vec::new();
        for id in ids {
            let item = self.intake_status(&id)?;
            if item.state == IntakeState::Awaiting
                || (item.state == IntakeState::Committed && item.expires_at <= now())
            {
                result.push(item);
            }
        }
        Ok(result)
    }

    pub fn confirm_intake(
        &self,
        id: &str,
        mut request: AddRequest,
        remember: bool,
        size: Option<u64>,
    ) -> Result<Intake> {
        let original = self.intake_status(id)?;
        if !(original.state == IntakeState::Awaiting && original.expires_at > now()
            || original.state == IntakeState::Committed && original.expires_at <= now())
        {
            bail!("This download request has expired or was already handled");
        }
        if request.url != original.request.url {
            bail!("The source URL cannot change during confirmation");
        }
        let job = make_download(request.clone(), &self.settings()?)?;
        if request.start_at.is_some_and(|t| t <= now()) {
            bail!("Choose a future scheduled time");
        }
        let check = check_destination(&job.directory, &job.filename, size, true)?;
        if check.exists {
            bail!("A file with this name exists. Choose another filename.");
        }
        if self
            .list()?
            .iter()
            .any(|d| d.directory == job.directory && d.filename == job.filename)
        {
            bail!("This filename is reserved by another download. Choose another filename.");
        }
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx =
            rusqlite::Transaction::new_unchecked(&conn, rusqlite::TransactionBehavior::Immediate)?;
        let mut item = read(&tx, id)?;
        let recovery = item.state == IntakeState::Committed && item.expires_at <= now();
        if !(item.state == IntakeState::Awaiting && item.expires_at > now() || recovery) {
            bail!("This download request has expired or was already handled");
        }
        if let Some(name) = request.queue.as_deref() {
            if item.queue_redirects.iter().any(|old| old == name)
                && !settings(&tx)?.saved_queues.iter().any(|q| q == name)
            {
                request.queue = item.request.queue.clone();
            }
        }
        item.request = request;
        item.remember = remember;
        if item.capture && !recovery {
            item.state = IntakeState::Ready;
        } else {
            activate(&tx, &mut item)?;
        }
        save(&tx, &item)?;
        tx.commit()?;
        Ok(item)
    }

    /// Abort is atomic with activation: if activation won, never tell Chrome to resume.
    pub fn change_intake(&self, id: &str, action: &str) -> Result<Intake> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx =
            rusqlite::Transaction::new_unchecked(&conn, rusqlite::TransactionBehavior::Immediate)?;
        let mut item = read(&tx, id)?;
        match action {
            "abort" => {
                if item.state != IntakeState::Activated {
                    item.state = IntakeState::Declined;
                }
            }
            "commit" if item.state == IntakeState::Committed => {}
            "commit" if item.state == IntakeState::Ready && item.expires_at > now() => {
                item.state = IntakeState::Committed;
            }
            "activate" if item.state == IntakeState::Activated => {}
            "activate" if item.state == IntakeState::Committed => {
                activate(&tx, &mut item)?;
            }
            _ => bail!("The download request is no longer available"),
        }
        save(&tx, &item)?;
        tx.commit()?;
        Ok(item)
    }
}

#[derive(Serialize)]
pub struct DestinationCheck {
    pub path: String,
    pub available: Option<u64>,
    pub exists: bool,
}

pub fn check_destination(
    directory: &Path,
    filename: &str,
    size: Option<u64>,
    create: bool,
) -> Result<DestinationCheck> {
    if !directory.is_absolute() || filename != safe_filename(filename) || filename.is_empty() {
        bail!("Choose an absolute folder and a valid filename");
    }
    let mut parent = directory;
    while !parent.exists() {
        parent = parent.parent().context("Folder is not available")?;
    }
    if !parent.is_dir() {
        bail!("The destination is not a folder");
    }
    let available = fs2::available_space(parent).ok();
    if let (Some(size), Some(free)) = (size, available) {
        if size > free {
            bail!("Not enough free disk space for this file");
        }
    }
    let test =
        tempfile::NamedTempFile::new_in(parent).context("Cannot write to the selected folder")?;
    drop(test);
    if create {
        std::fs::create_dir_all(directory).context("Cannot create the selected folder")?;
        let test = tempfile::NamedTempFile::new_in(directory)?;
        drop(test);
    }
    let path = directory.join(filename);
    Ok(DestinationCheck {
        path: path.to_string_lossy().into(),
        available,
        exists: path.exists(),
    })
}

#[derive(Serialize)]
pub struct PreviewInfo {
    pub filename: String,
    pub size: Option<u64>,
    pub mime: Option<String>,
    pub final_url: String,
    pub warning: Option<String>,
    pub directory: String,
    pub category: String,
}

pub async fn preview_metadata(request: &AddRequest, settings: &Settings) -> Result<PreviewInfo> {
    let job = make_download(request.clone(), settings)?;
    if job.media.is_some() {
        return Ok(PreviewInfo {
            filename: job.filename,
            size: None,
            mime: Some("Video · audio/video merge or streaming playlist".into()),
            final_url: job.url,
            warning: Some(if crate::media_available() {
                "FFmpeg will save the observed unprotected streams after confirmation. Size is unknown; pausing restarts this media transfer. Connections and rate limits do not apply. Expiring URLs may require playing the video and sending it again."
            } else {
                "FFmpeg is missing. Install FFmpeg and restart Rava before downloading this video."
            }.into()),
            directory: job.directory.to_string_lossy().into(),
            category: job.category,
        });
    }
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::limited(10));
    if let Some(proxy) = settings.proxy.as_ref().filter(|s| !s.is_empty()) {
        builder = builder.proxy(reqwest::Proxy::all(proxy)?);
    }
    let mut head = builder
        .build()?
        .head(&job.url)
        .header(reqwest::header::ACCEPT_ENCODING, "identity");
    if let Some(referer) = &job.referer {
        head = head.header(reqwest::header::REFERER, referer);
    }
    if let Some(agent) = &job.user_agent {
        head = head.header(reqwest::header::USER_AGENT, agent);
    }
    let response = head.send().await;
    let mut info = PreviewInfo {
        filename: job.filename,
        size: None,
        mime: None,
        final_url: job.url,
        warning: None,
        directory: job.directory.to_string_lossy().into(),
        category: job.category,
    };
    match response {
        Ok(response) if response.status().is_success() => {
            validate_url(response.url().as_str())?;
            info.final_url = response.url().to_string();
            info.size = response.headers().get(reqwest::header::CONTENT_LENGTH).and_then(|v|v.to_str().ok()).and_then(|s|s.parse().ok());
            info.mime = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v|v.to_str().ok()).map(|s|s.chars().take(100).collect());
            let mut server_name = None;
            if request.filename.is_none() || request.filename_is_suggestion {
                if let Some(header) = response.headers().get(reqwest::header::CONTENT_DISPOSITION).and_then(|v|v.to_str().ok()) {
                    let parts: Vec<_> = header.split(';').filter_map(|s|s.trim().split_once('=')).collect();
                    let utf8 = parts.iter().find(|(k,_)|k.eq_ignore_ascii_case("filename*")).and_then(|(_,v)|v.split_once("''")).filter(|(charset,_)|charset.eq_ignore_ascii_case("utf-8")).map(|(_,v)|percent_encoding::percent_decode_str(v).decode_utf8_lossy().into_owned());
                    let plain = parts.iter().find(|(k,_)|k.eq_ignore_ascii_case("filename")).map(|(_,v)|v.trim_matches('"').to_string());
                    server_name = utf8.or(plain);
                }
            }
            info.filename = crate::suggest_filename(request, settings, server_name.as_deref(), info.mime.as_deref());
        },
        Ok(response) => info.warning = Some(format!("Metadata unavailable (HTTP {}). Size is unknown; you can still confirm the download.", response.status().as_u16())),
        Err(_) => info.warning = Some("Metadata could not be fetched. Size is unknown; you can retry or confirm the download.".into()),
    }
    let resolved = make_download(
        AddRequest {
            filename: Some(info.filename.clone()),
            filename_is_suggestion: false,
            ..request.clone()
        },
        settings,
    )?;
    info.directory = resolved.directory.to_string_lossy().into();
    info.category = resolved.category;
    Ok(info)
}
