//! Capture only HTTP(S) sources already observed by the browser. No site
//! extraction, signature transformation, cookie access or DRM key handling.
use crate::{Download, Manager, MediaKind, Segment, Settings};
use anyhow::{bail, Context, Result};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio_util::sync::CancellationToken;

fn tool() -> PathBuf {
    let name = if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    if let Ok(exe) = std::env::current_exe() {
        let sibling = exe.with_file_name(name);
        if sibling.is_file() {
            return sibling;
        }
    }
    PathBuf::from(name)
}

pub fn media_available() -> bool {
    let mut command = std::process::Command::new(tool());
    command
        .arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.status().is_ok_and(|s| s.success())
}

fn input(
    command: &mut tokio::process::Command,
    url: &str,
    job: &Download,
    settings: &Settings,
) -> Result<()> {
    crate::validate_url(url)?;
    command.args([
        "-protocol_whitelist",
        "http,https,tcp,tls",
        "-protocol_blacklist",
        "file,crypto,data,concat,concatf,subfile",
        "-rw_timeout",
        "30000000",
    ]);
    if url.starts_with("https://") {
        command.args(["-tls_verify", "1"]);
    }
    if let Some(referer) = &job.referer {
        command.args(["-referer", referer]);
    }
    if let Some(agent) = &job.user_agent {
        command.args(["-user_agent", agent]);
    }
    if let Some(proxy) = settings.proxy.as_deref().filter(|s| !s.is_empty()) {
        if !proxy.starts_with("http://") {
            bail!("Streaming video requires an HTTP proxy or no proxy; SOCKS/HTTPS proxy forwarding is unavailable");
        }
        command.args(["-http_proxy", proxy]);
    }
    command.args(["-i", url]);
    Ok(())
}

pub(crate) async fn run(
    manager: Arc<Manager>,
    id: &str,
    settings: &Settings,
    cancel: CancellationToken,
) -> Result<String> {
    let job = manager.get(id).await?;
    let media = job.media.as_ref().context("Missing media sources")?;
    if settings.speed_limit_kib != 0 {
        bail!("Set this video's speed limit to unlimited; media streaming cannot enforce a KiB/s limit");
    }
    tokio::fs::create_dir_all(&job.directory).await?;
    let output = tempfile::NamedTempFile::new_in(&job.directory)?;
    let mut command = tokio::process::Command::new(tool());
    command.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"]);
    input(&mut command, &job.url, &job, settings)?;
    if matches!(media.kind, MediaKind::Hls | MediaKind::Dash) {
        // Inspect only the requested manifest after approval, never keys. The
        // subprocess protocol allowlist additionally blocks nested crypto/file.
        let mut builder = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::limited(5));
        if let Some(proxy) = settings.proxy.as_deref().filter(|s| !s.is_empty()) {
            builder = builder.proxy(reqwest::Proxy::all(proxy)?);
        }
        let mut request = builder.build()?.get(&job.url);
        if let Some(referer) = &job.referer {
            request = request.header("Referer", referer);
        }
        if let Some(agent) = &job.user_agent {
            request = request.header("User-Agent", agent);
        }
        let check = async {
            let response = request.send().await.map_err(|e| e.without_url())?;
            if !response.status().is_success() {
                bail!(
                    "The video playlist is unavailable (HTTP {})",
                    response.status().as_u16()
                );
            }
            let mut chunks = response.bytes_stream();
            let mut bytes = Vec::new();
            while let Some(chunk) = chunks.next().await {
                let chunk = chunk.map_err(|e| e.without_url())?;
                if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
                    bail!("The video playlist exceeds the supported size");
                }
                bytes.extend_from_slice(&chunk);
            }
            let text = String::from_utf8_lossy(&bytes).to_lowercase();
            if text.contains("contentprotection")
                || text.lines().any(|line| {
                    (line.starts_with("#ext-x-key:") || line.starts_with("#ext-x-session-key:"))
                        && !line.contains("method=none")
                })
            {
                bail!("Encrypted/protected video is not supported; no keys are requested");
            }
            Ok::<_, anyhow::Error>(())
        };
        tokio::select! { _ = cancel.cancelled() => bail!("Paused"), result = check => result? }
    }
    if media.kind == MediaKind::Split {
        input(
            &mut command,
            media.audio_url.as_deref().context("Missing audio source")?,
            &job,
            settings,
        )?;
        command.args(["-map", "0:v:0", "-map", "1:a:0"]);
    } else {
        command.args(["-map", "0:v:0", "-map", "0:a:0?"]);
    }
    // Stream copy avoids re-encoding. Never pass decryption keys or enable the
    // crypto protocol. URLs/FFmpeg stderr can contain signed tokens: discard it.
    command.args([
        "-c",
        "copy",
        "-sn",
        "-dn",
        "-f",
        if job.filename.to_lowercase().ends_with(".mp4") {
            "mp4"
        } else {
            "matroska"
        },
    ]);
    command
        .arg(output.path())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let mut child = command
        .spawn()
        .context("FFmpeg is required. Install FFmpeg and restart Rava and Chrome")?;
    manager
        .update(id, |j| {
            j.resumable = false;
            j.total = None;
            j.connections = if media.kind == MediaKind::Split { 2 } else { 1 };
            j.segments = vec![Segment {
                index: 0,
                start: 0,
                end: None,
                downloaded: 0,
                complete: false,
            }];
        })
        .await?;
    let mut timer = tokio::time::interval(Duration::from_millis(500));
    let status = loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                child.kill().await.ok();
                child.wait().await.ok();
                bail!("Paused; media capture restarts when resumed");
            },
            status = child.wait() => break status?,
            _ = timer.tick() => {
                let bytes = tokio::fs::metadata(output.path()).await.map(|m|m.len()).unwrap_or(0);
                manager.progress(id, 0, bytes, false).await?;
            }
        }
    };
    if !status.success() {
        bail!("Video transfer failed. The URL may have expired, need browser authentication, contain encrypted segments, or be unavailable. Play the video again and resend its source.");
    }
    let length = output.as_file().metadata()?.len();
    if length == 0 {
        bail!("The video source produced an empty file");
    }
    let expected = job.expected_sha256.clone();
    let hash_cancel = cancel.clone();
    let (output, hash) = tokio::task::spawn_blocking(move || -> Result<_> {
        use std::io::Read;
        let mut file = output.reopen()?;
        let mut hash = Sha256::new();
        let mut buffer = vec![0u8; 256 * 1024];
        loop {
            if hash_cancel.is_cancelled() {
                bail!("Paused");
            }
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
        }
        let hash = format!("{:x}", hash.finalize());
        if expected.is_some_and(|h| h != hash) {
            bail!("SHA-256 mismatch; video was not published");
        }
        output.as_file().sync_all()?;
        Ok((output, hash))
    })
    .await??;
    manager.progress(id, 0, length, true).await?;
    manager
        .update(id, |j| {
            j.total = Some(length);
            j.sha256 = Some(hash.clone());
        })
        .await?;
    if cancel.is_cancelled() {
        bail!("Paused");
    }
    output
        .persist_noclobber(job.directory.join(&job.filename))
        .map_err(|e| e.error)
        .context("Cannot publish video; destination may already exist")?;
    Ok(hash)
}
