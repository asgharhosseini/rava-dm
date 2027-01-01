use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use url::Url;

pub const GITHUB_URL: &str = "https://github.com/asgharhosseini";
pub const DONATE_URL: &str = "https://donofa.ir/asgharhosseiniv";

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Queued,
    Scheduled,
    Downloading,
    Pausing,
    Paused,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Segment {
    pub index: usize,
    pub start: u64,
    pub end: Option<u64>,
    pub downloaded: u64,
    pub complete: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Download {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub directory: PathBuf,
    pub status: Status,
    pub category: String,
    pub queue: String,
    pub created_at: u64,
    pub start_at: Option<u64>,
    pub total: Option<u64>,
    pub downloaded: u64,
    pub speed: u64,
    pub connections: usize,
    pub resumable: bool,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub segments: Vec<Segment>,
    pub error: Option<String>,
    pub sha256: Option<String>,
    pub expected_sha256: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    #[serde(default)]
    pub connection_limit: Option<usize>,
    #[serde(default)]
    pub speed_limit_kib: Option<u64>,
    #[serde(default)]
    pub media: Option<MediaRequest>,
    #[serde(default)]
    pub pause_reason: Option<PauseReason>,
    #[serde(default)]
    pub end_action: Option<EndAction>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub download_dir: PathBuf,
    pub max_downloads: usize,
    pub connections: usize,
    pub speed_limit_kib: u64,
    pub proxy: Option<String>,
    pub categorize: bool,
    pub theme: String,
    pub language: String,
    pub last_download_dir: Option<PathBuf>,
    pub last_queue: String,
    pub saved_queues: Vec<String>,
    pub downloads_paused: bool,
    pub paused_queues: Vec<String>,
    pub show_completion_dialogs: bool,
    pub default_queue: String,
    pub remember_last_queue: bool,
    pub naming_mode: NamingMode,
    pub progress_auto_open: bool,
    pub progress_always_on_top: bool,
    pub queue_options: std::collections::BTreeMap<String, QueueOptions>,
    pub download_end_action: EndAction,
    pub end_action_delay: u64,
}

impl Default for Settings {
    fn default() -> Self {
        let directory = directories::UserDirs::new()
            .map(|d| d.download_dir().unwrap_or(d.home_dir()).join("Rava"))
            .unwrap_or_else(|| PathBuf::from("downloads"));
        Self {
            download_dir: directory,
            max_downloads: 3,
            connections: 8,
            speed_limit_kib: 0,
            proxy: None,
            categorize: true,
            theme: "system".into(),
            language: "en".into(),
            last_download_dir: None,
            last_queue: "Main queue".into(),
            saved_queues: vec!["Main queue".into()],
            downloads_paused: false,
            paused_queues: Vec::new(),
            show_completion_dialogs: true,
            default_queue: "Main queue".into(),
            remember_last_queue: true,
            naming_mode: NamingMode::Smart,
            progress_auto_open: true,
            progress_always_on_top: false,
            queue_options: Default::default(),
            download_end_action: EndAction::None,
            end_action_delay: 60,
        }
    }
}

impl Settings {
    pub fn validate(&self) -> Result<()> {
        if !(15..=3600).contains(&self.end_action_delay) {
            bail!("End-action countdown must be between 15 and 3600 seconds");
        }
        if self.queue_options.len() > 1000 {
            bail!("Too many queue profiles");
        }
        for (name, options) in &self.queue_options {
            queue_name(name)?;
            options.validate()?;
        }
        if !(1..=16).contains(&self.max_downloads) || !(1..=16).contains(&self.connections) {
            bail!("Concurrency must be between 1 and 16");
        }
        if self.speed_limit_kib > 1_000_000_000 {
            bail!("Speed limit is too large");
        }
        if !self.download_dir.is_absolute() {
            bail!("Choose an absolute download directory");
        }
        if self
            .last_download_dir
            .as_ref()
            .is_some_and(|p| !p.is_absolute())
            || self.saved_queues.len() > 1000
            || self.paused_queues.len() > 1000
            || self
                .saved_queues
                .iter()
                .chain(self.paused_queues.iter())
                .chain(std::iter::once(&self.last_queue))
                .chain(std::iter::once(&self.default_queue))
                .any(|q| q.trim().is_empty() || q.len() > 80)
        {
            bail!("Invalid saved download preferences");
        }
        if !["system", "light", "dark"].contains(&self.theme.as_str()) {
            bail!("Invalid theme");
        }
        if !["en", "fa"].contains(&self.language.as_str()) {
            bail!("Invalid language");
        }
        if let Some(proxy) = self.proxy.as_ref().filter(|v| !v.is_empty()) {
            let url = Url::parse(proxy)?;
            if !["http", "https", "socks5", "socks5h"].contains(&url.scheme())
                || url.host_str().is_none()
            {
                bail!("Use an HTTP, HTTPS or SOCKS5 proxy URL");
            }
            if !url.username().is_empty() || url.password().is_some() {
                bail!("Proxy passwords are not stored in this release");
            }
        }
        Ok(())
    }
}

pub fn queue_name(value: &str) -> Result<String> {
    let name = value.trim();
    if name.is_empty() || name.len() > 80 || name.chars().any(char::is_control) {
        bail!("Queue names must contain 1–80 bytes without control characters");
    }
    Ok(name.to_string())
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum QueueEdit {
    Create {
        name: String,
    },
    Rename {
        name: String,
        new_name: String,
    },
    Delete {
        name: String,
        target: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NamingMode {
    #[default]
    Smart,
    Original,
    PageTitle,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EndAction {
    #[default]
    None,
    Quit,
    Sleep,
    Shutdown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PauseReason {
    Manual,
    Queue,
    Schedule,
    Interrupted,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QueueOrder {
    #[default]
    Oldest,
    Newest,
    Name,
    Size,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QueueOptions {
    pub max_downloads: Option<usize>,
    pub order: QueueOrder,
    pub schedule: Option<QueueSchedule>,
    pub end_action: EndAction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct QueueSchedule {
    pub enabled: bool,
    pub start_at: u64,
    pub stop_at: Option<u64>,
    #[serde(default)]
    pub started: bool,
    #[serde(default)]
    pub finished: bool,
}

impl QueueOptions {
    pub fn validate(&self) -> Result<()> {
        if self.max_downloads.is_some_and(|n| !(1..=16).contains(&n)) {
            bail!("Queue concurrency must be between 1 and 16");
        }
        if let Some(s) = &self.schedule {
            if s.start_at == 0
                || s.start_at > 253402300799
                || s.stop_at
                    .is_some_and(|t| t <= s.start_at || t > 253402300799)
            {
                bail!("Choose a valid start time and a later stop time");
            }
        }
        Ok(())
    }
    pub fn permits_start(&self, time: u64) -> bool {
        self.schedule.as_ref().is_none_or(|s| {
            !s.enabled || (!s.finished && time >= s.start_at && s.stop_at.is_none_or(|t| time < t))
        })
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AddRequest {
    pub url: String,
    pub filename: Option<String>,
    #[serde(default)]
    pub filename_is_suggestion: bool,
    pub page_title: Option<String>,
    pub media_title: Option<String>,
    pub end_action: Option<EndAction>,
    pub directory: Option<PathBuf>,
    pub queue: Option<String>,
    pub start_at: Option<u64>,
    pub paused: Option<bool>,
    pub expected_sha256: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    pub connection_limit: Option<usize>,
    pub speed_limit_kib: Option<u64>,
    pub media: Option<MediaRequest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MediaRequest {
    pub kind: MediaKind,
    pub audio_url: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaKind {
    Split,
    Hls,
    Dash,
}

pub fn validate_url(value: &str) -> Result<Url> {
    if value.len() > 16384 {
        bail!("URL is too long");
    }
    let url =
        Url::parse(value.trim()).map_err(|_| anyhow::anyhow!("Enter a valid HTTP or HTTPS URL"))?;
    if !["http", "https"].contains(&url.scheme()) || url.host_str().is_none() {
        bail!("Only HTTP and HTTPS downloads are available in this release");
    }
    if !url.username().is_empty() || url.password().is_some() {
        bail!("URLs containing credentials are not accepted");
    }
    Ok(url)
}

pub fn safe_filename(value: &str) -> String {
    let extension = std::path::Path::new(value)
        .extension()
        .and_then(|v| v.to_str())
        .filter(|v| v.len() <= 10 && !v.is_empty() && v.chars().all(|c| c.is_ascii_alphanumeric()));
    let suffix = extension.map(|e| format!(".{e}")).unwrap_or_default();
    let base = if suffix.is_empty() {
        value
    } else {
        &value[..value.len() - suffix.len()]
    };
    let mut budget = 180usize.saturating_sub(suffix.len());
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_control()
                || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                || "<>:\"/\\|?*".contains(c)
            {
                '_'
            } else {
                c
            }
        })
        .take_while(|c| {
            if c.len_utf8() > budget {
                false
            } else {
                budget -= c.len_utf8();
                true
            }
        })
        .collect();
    let cleaned = format!("{cleaned}{suffix}");
    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']);
    let stem = trimmed.split('.').next().unwrap_or("").to_uppercase();
    if trimmed.is_empty()
        || [
            "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
            "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
        ]
        .contains(&stem.as_str())
    {
        format!("download_{}", trimmed.replace('.', "_"))
    } else {
        trimmed.into()
    }
}

pub fn category(filename: &str) -> &'static str {
    let ext = filename.rsplit('.').next().unwrap_or("").to_lowercase();
    match ext.as_str() {
        "mp4" | "mkv" | "webm" | "mov" | "avi" => "Video",
        "mp3" | "flac" | "wav" | "ogg" | "m4a" => "Audio",
        "zip" | "7z" | "rar" | "gz" | "tar" | "xz" => "Archives",
        "exe" | "msi" | "dmg" | "pkg" | "appimage" => "Applications",
        "pdf" | "doc" | "docx" | "txt" | "epub" | "xlsx" => "Documents",
        "png" | "jpg" | "jpeg" | "svg" | "webp" | "gif" => "Images",
        _ => "Other",
    }
}

pub fn make_download(request: AddRequest, settings: &Settings) -> Result<Download> {
    if request
        .page_title
        .iter()
        .chain(request.media_title.iter())
        .any(|v| v.len() > 8192)
    {
        bail!("Page and media titles must be at most 8192 bytes");
    }
    if let Some(media) = &request.media {
        match (media.kind, &media.audio_url) {
            (MediaKind::Split, Some(audio)) => {
                validate_url(audio)?;
            }
            (MediaKind::Hls | MediaKind::Dash, None) => {}
            _ => bail!("Invalid video/audio source selection"),
        }
    }
    if request
        .connection_limit
        .is_some_and(|n| !(1..=16).contains(&n))
    {
        bail!("Connections must be between 1 and 16");
    }
    let url = validate_url(&request.url)?;
    if let Some(referer) = &request.referer {
        validate_url(referer)?;
    }
    if request
        .user_agent
        .as_ref()
        .is_some_and(|s| s.len() > 512 || s.contains(['\r', '\n']))
    {
        bail!("Invalid user agent");
    }
    if request
        .expected_sha256
        .as_ref()
        .is_some_and(|h| h.len() != 64 || !h.chars().all(|c| c.is_ascii_hexdigit()))
    {
        bail!("SHA-256 must contain exactly 64 hexadecimal characters");
    }
    let filename = crate::suggest_filename(&request, settings, None, None);
    if request.media.is_some()
        && !["mkv", "mp4"]
            .iter()
            .any(|ext| filename.to_lowercase().ends_with(&format!(".{ext}")))
    {
        bail!("Choose an .mkv or .mp4 filename for streaming video");
    }
    let category = category(&filename).to_string();
    let directory = request.directory.unwrap_or_else(|| {
        if let Some(path) = &settings.last_download_dir {
            path.clone()
        } else if settings.categorize {
            settings.download_dir.join(&category)
        } else {
            settings.download_dir.clone()
        }
    });
    if !directory.is_absolute() {
        bail!("Download directory must be absolute");
    }
    let queue = queue_name(
        &request
            .queue
            .unwrap_or_else(|| settings.default_queue.clone()),
    )?;
    let status = if request.paused.unwrap_or(false) {
        Status::Paused
    } else if request.start_at.is_some_and(|time| time > now()) {
        Status::Scheduled
    } else {
        Status::Queued
    };
    Ok(Download {
        id: uuid::Uuid::new_v4().to_string(),
        url: url.into(),
        filename,
        directory,
        category,
        queue,
        created_at: now(),
        start_at: request.start_at,
        status,
        total: None,
        downloaded: 0,
        speed: 0,
        connections: 0,
        resumable: false,
        etag: None,
        last_modified: None,
        segments: Vec::new(),
        error: None,
        sha256: None,
        expected_sha256: request.expected_sha256.map(|v| v.to_lowercase()),
        referer: request.referer,
        user_agent: request.user_agent,
        connection_limit: request.connection_limit,
        speed_limit_kib: request.speed_limit_kib,
        media: request.media,
        end_action: request.end_action,
        pause_reason: request
            .paused
            .unwrap_or(false)
            .then_some(PauseReason::Manual),
    })
}
