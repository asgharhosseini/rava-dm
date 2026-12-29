use crate::{Download, Manager, Segment, Settings};
use anyhow::{bail, Context, Result};
use futures_util::StreamExt;
use reqwest::{header, Client, RequestBuilder, Response, StatusCode};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{fs::OpenOptions, io::AsyncWriteExt, sync::Mutex, task::JoinSet};
use tokio_util::sync::CancellationToken;

struct Metadata {
    total: Option<u64>,
    ranged: bool,
    etag: Option<String>,
    modified: Option<String>,
}

fn client(settings: &Settings) -> Result<Client> {
    let mut builder = Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::limited(10))
        .user_agent(concat!("Rava/", env!("CARGO_PKG_VERSION")));
    if let Some(proxy) = settings.proxy.as_ref().filter(|p| !p.is_empty()) {
        builder = builder.proxy(reqwest::Proxy::all(proxy)?);
    }
    Ok(builder.build()?)
}

fn request(client: &Client, job: &Download) -> RequestBuilder {
    let mut request = client
        .get(&job.url)
        .header(header::ACCEPT_ENCODING, "identity");
    if let Some(value) = &job.referer {
        request = request.header(header::REFERER, value);
    }
    if let Some(value) = &job.user_agent {
        request = request.header(header::USER_AGENT, value);
    }
    request
}

async fn send(request: RequestBuilder, cancel: &CancellationToken) -> Result<Response> {
    for attempt in 0..4 {
        let request = request.try_clone().context("Cannot retry request")?;
        let response = tokio::select! {
            _ = cancel.cancelled() => bail!("Paused"),
            response = request.send() => response.map_err(|e| e.without_url()),
        };
        match response {
            Ok(response)
                if response.status() == StatusCode::TOO_MANY_REQUESTS
                    || response.status().is_server_error() =>
            {
                if attempt == 3 {
                    bail!(
                        "Server returned HTTP {} after retries",
                        response.status().as_u16()
                    );
                }
                let delay = response
                    .headers()
                    .get(header::RETRY_AFTER)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(1 << attempt)
                    .min(60);
                tokio::select! { _ = cancel.cancelled() => bail!("Paused"), _ = tokio::time::sleep(Duration::from_secs(delay)) => {} }
            }
            Ok(response) => {
                if !response.status().is_success()
                    && response.status() != StatusCode::RANGE_NOT_SATISFIABLE
                {
                    bail!("Server returned HTTP {}", response.status().as_u16());
                }
                if response
                    .headers()
                    .get(header::CONTENT_ENCODING)
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|s| s != "identity")
                {
                    bail!(
                        "Server ignored identity encoding; refusing to combine encoded byte ranges"
                    );
                }
                return Ok(response);
            }
            Err(error) => {
                if attempt == 3 {
                    return Err(error.into());
                }
                tokio::select! { _ = cancel.cancelled() => bail!("Paused"), _ = tokio::time::sleep(Duration::from_secs(1 << attempt)) => {} }
            }
        }
    }
    bail!("Request retry limit reached")
}

pub fn parse_content_range(value: &str) -> Option<(u64, u64, u64)> {
    let (range, total) = value.strip_prefix("bytes ")?.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    let (start, end, total) = (start.parse().ok()?, end.parse().ok()?, total.parse().ok()?);
    if start <= end && end < total {
        Some((start, end, total))
    } else {
        None
    }
}

async fn probe(client: &Client, job: &Download, cancel: &CancellationToken) -> Result<Metadata> {
    let response = send(
        request(client, job).header(header::RANGE, "bytes=0-0"),
        cancel,
    )
    .await?;
    if response.status() == StatusCode::RANGE_NOT_SATISFIABLE {
        if response
            .headers()
            .get(header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            == Some("bytes */0")
        {
            return Ok(Metadata {
                total: Some(0),
                ranged: false,
                etag: None,
                modified: None,
            });
        }
        bail!("Server rejected the probe byte range (HTTP 416)");
    }
    let ranged = response.status() == StatusCode::PARTIAL_CONTENT;
    let total = if ranged {
        let (start, end, total) = response
            .headers()
            .get(header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_content_range)
            .context("Server returned an invalid Content-Range")?;
        if start != 0 || end != 0 {
            bail!("Server returned an unexpected probe range");
        }
        Some(total)
    } else {
        response.content_length()
    };
    Ok(Metadata {
        total,
        ranged,
        etag: response
            .headers()
            .get(header::ETAG)
            .and_then(|v| v.to_str().ok())
            .filter(|v| !v.starts_with("W/"))
            .map(str::to_owned),
        modified: response
            .headers()
            .get(header::LAST_MODIFIED)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned),
    })
}

pub fn plan_segments(total: Option<u64>, ranged: bool, connections: usize) -> Vec<Segment> {
    match (total, ranged) {
        (Some(size), true) if size > 0 => {
            // Small work units are distributed to free connections as they finish.
            // Cap the plan at 128 units to bound durable metadata overhead.
            let target =
                (size / connections.clamp(1, 16) as u64).clamp(1024 * 1024, 8 * 1024 * 1024);
            let chunk = target.max(size.div_ceil(128));
            (0..size.div_ceil(chunk))
                .map(|i| Segment {
                    index: i as usize,
                    start: i * chunk,
                    end: Some(((i + 1) * chunk).min(size) - 1),
                    downloaded: 0,
                    complete: false,
                })
                .collect()
        }
        _ => vec![Segment {
            index: 0,
            start: 0,
            end: total.and_then(|n| n.checked_sub(1)),
            downloaded: 0,
            complete: false,
        }],
    }
}

struct Limiter {
    next: Mutex<Instant>,
    bytes_per_second: u64,
}
impl Limiter {
    async fn consume(&self, bytes: usize, cancel: &CancellationToken) -> Result<()> {
        if self.bytes_per_second == 0 {
            return Ok(());
        }
        let deadline = {
            let mut next = self.next.lock().await;
            let start = (*next).max(Instant::now());
            *next = start + Duration::from_secs_f64(bytes as f64 / self.bytes_per_second as f64);
            *next
        };
        tokio::select! { _ = cancel.cancelled() => bail!("Paused"), _ = tokio::time::sleep_until(deadline.into()) => Ok(()) }
    }
}

pub(crate) async fn run(
    manager: Arc<Manager>,
    id: &str,
    settings: &Settings,
    cancel: CancellationToken,
) -> Result<String> {
    if manager.get(id).await?.media.is_some() {
        return crate::media::run(manager, id, settings, cancel).await;
    }
    let client = client(settings)?;
    let previous = manager.get(id).await?;
    let meta = probe(&client, &previous, &cancel).await?;
    let same_identity = match (&previous.etag, &meta.etag) {
        (Some(a), Some(b)) => a == b,
        (None, None) => previous.last_modified.is_some() && previous.last_modified == meta.modified,
        _ => false,
    };
    let resume = meta.ranged
        && previous.resumable
        && previous.total == meta.total
        && same_identity
        && !previous.segments.is_empty();
    let directory = manager.store.root.join("parts").join(id);
    if !resume && directory.exists() {
        tokio::fs::remove_dir_all(&directory).await?;
    }
    tokio::fs::create_dir_all(&directory).await?;
    let mut segments = if resume {
        previous.segments.clone()
    } else {
        plan_segments(meta.total, meta.ranged, settings.connections)
    };
    for segment in &mut segments {
        let path = directory.join(format!("{}.part", segment.index));
        let length = tokio::fs::metadata(&path)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        // Only trust the durable checkpoint, and discard uncheckpointed bytes.
        segment.downloaded = segment.downloaded.min(length);
        segment.complete = segment
            .end
            .is_some_and(|end| segment.downloaded == end - segment.start + 1);
    }
    let ranged = meta.ranged;
    let count = settings.connections.min(segments.len()).max(1);
    manager
        .update(id, |job| {
            job.total = meta.total;
            job.resumable = ranged;
            job.etag = meta.etag;
            job.last_modified = meta.modified;
            job.segments = segments.clone();
            job.sha256 = None;
            job.connections = count;
        })
        .await?;
    let job = manager.get(id).await?;
    let limiter = Arc::new(Limiter {
        next: Mutex::new(Instant::now()),
        bytes_per_second: settings.speed_limit_kib.saturating_mul(1024),
    });
    let mut pending = segments.into_iter().filter(|s| !s.complete);
    let mut workers = JoinSet::new();
    let workers_cancel = cancel.child_token();
    loop {
        while workers.len() < count && !cancel.is_cancelled() {
            let Some(segment) = pending.next() else {
                break;
            };
            let (manager, client, job, directory, limiter, cancel) = (
                manager.clone(),
                client.clone(),
                job.clone(),
                directory.clone(),
                limiter.clone(),
                workers_cancel.clone(),
            );
            workers.spawn(async move {
                download_part(manager, client, job, segment, directory, limiter, cancel).await
            });
        }
        let Some(result) = workers.join_next().await else {
            break;
        };
        let result = result
            .context("Download worker stopped unexpectedly")
            .and_then(|r| r);
        if let Err(error) = result {
            workers_cancel.cancel();
            while workers.join_next().await.is_some() {}
            return Err(error);
        }
    }
    if cancel.is_cancelled() {
        bail!("Paused");
    }
    let job = manager.get(id).await?;
    if !job.segments.iter().all(|s| s.complete) {
        bail!("Some segments are incomplete");
    }
    // Merge off the async executor, then publish without overwriting an existing file.
    let (prepare_job, prepare_directory, prepare_cancel) =
        (job.clone(), directory.clone(), cancel.clone());
    let (output, hash) = tokio::task::spawn_blocking(move || {
        assemble(&prepare_job, &prepare_directory, &prepare_cancel)
    })
    .await??;
    // Persist the publication intent before the atomic rename. Startup can reconcile
    // a crash between filesystem publication and the final SQLite state update.
    manager
        .update(id, |job| job.sha256 = Some(hash.clone()))
        .await?;
    tokio::task::spawn_blocking(move || -> Result<()> {
        if cancel.is_cancelled() {
            bail!("Paused");
        }
        output
            .persist_noclobber(job.directory.join(&job.filename))
            .map_err(|e| e.error)
            .context("Cannot publish file; destination may already exist")?;
        if let Err(error) = std::fs::remove_dir_all(&directory) {
            eprintln!("Temporary cleanup deferred: {error}");
        }
        Ok(())
    })
    .await??;
    Ok(hash)
}

async fn download_part(
    manager: Arc<Manager>,
    client: Client,
    job: Download,
    segment: Segment,
    directory: PathBuf,
    limiter: Arc<Limiter>,
    cancel: CancellationToken,
) -> Result<()> {
    let path = directory.join(format!("{}.part", segment.index));
    let mut downloaded = segment.downloaded;
    let mut file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&path)
        .await?;
    file.set_len(downloaded).await?;
    use tokio::io::AsyncSeekExt;
    file.seek(std::io::SeekFrom::Start(downloaded)).await?;
    for attempt in 0..4 {
        if cancel.is_cancelled() {
            bail!("Paused");
        }
        if !job.resumable && downloaded > 0 {
            file.set_len(0).await?;
            file.seek(std::io::SeekFrom::Start(0)).await?;
            downloaded = 0;
            manager.progress(&job.id, segment.index, 0, false).await?;
        }
        let mut req = request(&client, &job);
        if job.resumable {
            let end = segment.end.context("Missing range boundary")?;
            req = req.header(
                header::RANGE,
                format!("bytes={}-{end}", segment.start + downloaded),
            );
            if let Some(validator) = job.etag.as_ref().or(job.last_modified.as_ref()) {
                req = req.header(header::IF_RANGE, validator);
            }
        }
        let response = send(req, &cancel).await?;
        if response.status() == StatusCode::RANGE_NOT_SATISFIABLE {
            bail!("Server rejected this byte range (HTTP 416); retry to recheck the file");
        }
        if job.resumable {
            let range = response
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(parse_content_range);
            if response.status() != StatusCode::PARTIAL_CONTENT
                || range
                    != Some((
                        segment.start + downloaded,
                        segment.end.context("Missing range boundary")?,
                        job.total.context("Missing file size")?,
                    ))
            {
                bail!("Remote file changed or server returned a different byte range; retry to restart safely");
            }
            if job.etag.as_ref().is_some_and(|expected| {
                response
                    .headers()
                    .get(header::ETAG)
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|actual| actual != expected)
            }) {
                bail!("Remote file changed during download");
            }
        }
        let mut stream = response.bytes_stream();
        let mut checkpoint = Instant::now();
        let mut interrupted = false;
        loop {
            let chunk = tokio::select! {
                _ = cancel.cancelled() => {
                    file.flush().await?;
                    file.sync_data().await?;
                    manager.progress(&job.id, segment.index, downloaded, false).await?;
                    bail!("Paused");
                },
                next = stream.next() => next,
            };
            let Some(chunk) = chunk else {
                break;
            };
            let chunk = match chunk {
                Ok(chunk) => chunk,
                Err(_) => {
                    interrupted = true;
                    break;
                }
            };
            if let Some(end) = segment.end {
                if downloaded + chunk.len() as u64 > end - segment.start + 1 {
                    bail!("Server sent more data than the requested range");
                }
            }
            limiter.consume(chunk.len(), &cancel).await?;
            file.write_all(&chunk).await?;
            downloaded += chunk.len() as u64;
            if checkpoint.elapsed() >= Duration::from_millis(400) {
                file.flush().await?;
                file.sync_data().await?;
                manager
                    .progress(&job.id, segment.index, downloaded, false)
                    .await?;
                checkpoint = Instant::now();
            }
        }
        file.flush().await?;
        file.sync_data().await?;
        let complete = !interrupted
            && segment
                .end
                .is_none_or(|end| downloaded == end - segment.start + 1);
        manager
            .progress(&job.id, segment.index, downloaded, complete)
            .await?;
        if complete {
            return Ok(());
        }
        if attempt < 3 {
            tokio::select! { _ = cancel.cancelled() => bail!("Paused"), _ = tokio::time::sleep(Duration::from_secs(1 << attempt)) => {} }
        }
    }
    bail!("Connection ended before this segment was complete; resume to retry")
}

fn assemble(
    job: &Download,
    directory: &Path,
    cancel: &CancellationToken,
) -> Result<(tempfile::NamedTempFile, String)> {
    use std::io::{Read, Write};
    std::fs::create_dir_all(&job.directory)?;
    let mut output = tempfile::NamedTempFile::new_in(&job.directory)?;
    let mut hash = Sha256::new();
    let mut bytes = 0u64;
    let mut buffer = vec![0u8; 256 * 1024];
    for segment in &job.segments {
        let mut input = std::fs::File::open(directory.join(format!("{}.part", segment.index)))?;
        loop {
            if cancel.is_cancelled() {
                bail!("Paused");
            }
            let count = input.read(&mut buffer)?;
            if count == 0 {
                break;
            }
            output.write_all(&buffer[..count])?;
            hash.update(&buffer[..count]);
            bytes += count as u64;
        }
    }
    if job.total.is_some_and(|total| total != bytes) {
        bail!("Downloaded size does not match the remote file");
    }
    let hash = format!("{:x}", hash.finalize());
    if job
        .expected_sha256
        .as_ref()
        .is_some_and(|expected| expected != &hash)
    {
        bail!("SHA-256 mismatch: the file was not published");
    }
    output.as_file().sync_all()?;
    Ok((output, hash))
}

pub(crate) fn published_file_matches(job: &Download) -> Result<bool> {
    use std::io::Read;
    let Some(expected) = &job.sha256 else {
        return Ok(false);
    };
    let path = job.directory.join(&job.filename);
    if !path.is_file()
        || job
            .total
            .is_some_and(|n| path.metadata().map(|m| m.len() != n).unwrap_or(true))
    {
        return Ok(false);
    }
    let mut file = std::fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    loop {
        let size = file.read(&mut buffer)?;
        if size == 0 {
            break;
        }
        hash.update(&buffer[..size]);
    }
    Ok(format!("{:x}", hash.finalize()) == *expected)
}
