use crate::{transfer, AddRequest, Download, QueueEdit, Settings, Status, Store};
use anyhow::{bail, Context, Result};
use fs2::FileExt;
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Instant,
};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

struct Inner {
    jobs: Vec<Download>,
    active: HashMap<String, CancellationToken>,
    samples: HashMap<String, (Instant, u64)>,
}

pub struct Manager {
    pub(crate) store: Arc<Store>,
    inner: Mutex<Inner>,
    stop: CancellationToken,
    suspended: AtomicBool,
    changing: AtomicBool,
    changes: Mutex<()>,
    _lease: File,
}

impl Manager {
    pub fn pending(&self) -> Result<Vec<crate::Intake>> {
        self.store.pending_intakes()
    }
    pub fn prepare(&self, request: AddRequest) -> Result<crate::Intake> {
        self.store.prepare_intake(request, false)
    }
    pub fn confirm(
        &self,
        id: &str,
        request: AddRequest,
        remember: bool,
        size: Option<u64>,
    ) -> Result<crate::Intake> {
        self.store.confirm_intake(id, request, remember, size)
    }
    pub fn decline(&self, id: &str) -> Result<crate::Intake> {
        self.store.change_intake(id, "abort")
    }
    pub fn open(root: &Path) -> Result<Arc<Self>> {
        let store = Arc::new(Store::open(root)?);
        let lease = std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(root.join("engine.lock"))?;
        lease
            .try_lock_exclusive()
            .context("Rava's download engine is already running")?;
        store.clear_completion_notices()?;
        let names = store.queue_names()?;
        if names.len() <= 1000 {
            store.update_settings(|s| s.saved_queues = names)?;
        }
        let mut jobs = store.list()?;
        for job in &mut jobs {
            if matches!(job.status, Status::Downloading | Status::Pausing) {
                job.status = if transfer::published_file_matches(job).unwrap_or(false) {
                    Status::Completed
                } else {
                    Status::Paused
                };
                job.speed = 0;
                job.connections = 0;
                store.save(job)?;
            }
        }
        Ok(Arc::new(Self {
            store,
            inner: Mutex::new(Inner {
                jobs,
                active: HashMap::new(),
                samples: HashMap::new(),
            }),
            stop: CancellationToken::new(),
            suspended: AtomicBool::new(false),
            changing: AtomicBool::new(false),
            changes: Mutex::new(()),
            _lease: lease,
        }))
    }

    pub fn start(self: &Arc<Self>) {
        let weak = Arc::downgrade(self);
        let stop = self.stop.clone();
        tokio::spawn(async move {
            let mut timer = tokio::time::interval(std::time::Duration::from_millis(300));
            loop {
                tokio::select! { _ = stop.cancelled() => break, _ = timer.tick() => {} }
                let Some(manager) = weak.upgrade() else {
                    break;
                };
                if let Err(error) = manager.tick().await {
                    eprintln!("Rava scheduler: {error}");
                }
            }
        });
    }

    async fn tick(self: &Arc<Self>) -> Result<()> {
        let mut state = self.inner.lock().await;
        let settings = self.store.settings()?;
        if self.suspended.load(Ordering::SeqCst) || self.changing.load(Ordering::SeqCst) {
            return Ok(());
        }
        for job in self.store.list()? {
            if !state.jobs.iter().any(|d| d.id == job.id) {
                state.jobs.push(job);
            }
        }
        let available = settings.max_downloads.saturating_sub(state.active.len());
        let candidates: Vec<String> = state
            .jobs
            .iter()
            .filter(|j| {
                matches!(j.status, Status::Queued | Status::Scheduled)
                    && !settings.downloads_paused
                    && !settings.paused_queues.contains(&j.queue)
                    && j.start_at.is_none_or(|t| t <= crate::now())
                    && !state.active.contains_key(&j.id)
            })
            .take(available)
            .map(|d| d.id.clone())
            .collect();
        for id in candidates {
            let token = CancellationToken::new();
            let baseline = state
                .jobs
                .iter()
                .find(|j| j.id == id)
                .map(|j| j.downloaded)
                .unwrap_or(0);
            if let Some(job) = state.jobs.iter_mut().find(|j| j.id == id) {
                job.status = Status::Downloading;
                job.error = None;
                self.store.save(job)?;
            }
            state.active.insert(id.clone(), token.clone());
            state.samples.insert(id.clone(), (Instant::now(), baseline));
            let engine = self.clone();
            let mut config = settings.clone();
            if let Some(job) = state.jobs.iter().find(|j| j.id == id) {
                if let Some(value) = job.connection_limit {
                    config.connections = value;
                }
                if let Some(value) = job.speed_limit_kib {
                    config.speed_limit_kib = value;
                }
            }
            tokio::spawn(async move {
                let result = transfer::run(engine.clone(), &id, &config, token.clone()).await;
                let mut state = engine.inner.lock().await;
                state.active.remove(&id);
                state.samples.remove(&id);
                if let Some(job) = state.jobs.iter_mut().find(|j| j.id == id) {
                    job.speed = 0;
                    job.connections = 0;
                    match result {
                        Ok(hash) => {
                            job.status = Status::Completed;
                            job.sha256 = Some(hash);
                            job.error = None;
                        }
                        Err(_) if token.is_cancelled() => {
                            job.status = Status::Paused;
                            job.error = None;
                        }
                        Err(error) => {
                            job.status = Status::Failed;
                            job.error = Some(format!("{error:#}"));
                        }
                    }
                    if let Err(error) = engine.store.save_result(job) {
                        eprintln!("Cannot save download: {error}");
                    }
                }
            });
        }
        Ok(())
    }

    pub async fn list(&self) -> Vec<Download> {
        self.inner.lock().await.jobs.iter().rev().cloned().collect()
    }

    pub async fn get(&self, id: &str) -> Result<Download> {
        self.inner
            .lock()
            .await
            .jobs
            .iter()
            .find(|d| d.id == id)
            .cloned()
            .context("Download not found")
    }

    pub async fn add(&self, request: AddRequest) -> Result<Download> {
        let mut state = self.inner.lock().await;
        let job = self.store.enqueue(request)?;
        state.jobs.push(job.clone());
        Ok(job)
    }

    pub async fn pause(&self, id: &str) -> Result<()> {
        if self.changing.load(Ordering::SeqCst) {
            bail!("Download changes are being saved. Try again shortly.");
        }
        let mut state = self.inner.lock().await;
        let active = state.active.get(id).cloned();
        let job = state
            .jobs
            .iter_mut()
            .find(|j| j.id == id)
            .context("Download not found")?;
        if matches!(job.status, Status::Completed | Status::Failed) {
            return Ok(());
        }
        job.status = if active.is_some() {
            Status::Pausing
        } else {
            Status::Paused
        };
        job.speed = 0;
        self.store.save(job)?;
        if let Some(token) = active {
            token.cancel();
        }
        Ok(())
    }

    pub async fn resume(&self, id: &str) -> Result<()> {
        if self.changing.load(Ordering::SeqCst) {
            bail!("Download changes are being saved. Try again shortly.");
        }
        let mut state = self.inner.lock().await;
        if state.active.contains_key(id) {
            bail!("Wait for the current transfer to stop");
        }
        let job = state
            .jobs
            .iter_mut()
            .find(|j| j.id == id)
            .context("Download not found")?;
        if job.status == Status::Completed {
            bail!("This download is already complete");
        }
        job.status = Status::Queued;
        job.start_at = None;
        job.error = None;
        self.store.save(job)
    }

    pub async fn replace_url(&self, id: &str, url: &str) -> Result<()> {
        let parsed = crate::validate_url(url)?;
        let mut state = self.inner.lock().await;
        if state.active.contains_key(id) {
            bail!("Pause the download before replacing its URL");
        }
        let job = state
            .jobs
            .iter_mut()
            .find(|j| j.id == id)
            .context("Download not found")?;
        if job.status == Status::Completed {
            bail!("This download is already complete");
        }
        job.url = parsed.into();
        self.store.save(job)
    }

    pub async fn remove(&self, id: &str) -> Result<()> {
        let mut state = self.inner.lock().await;
        if state.active.contains_key(id) {
            bail!("Pause the download and wait before removing it");
        }
        let index = state
            .jobs
            .iter()
            .position(|j| j.id == id)
            .context("Download not found")?;
        // Only app-owned temporary files are removed. Completed user files remain intact.
        let path = self.store.root.join("parts").join(&state.jobs[index].id);
        if path.is_dir() {
            std::fs::remove_dir_all(path)?;
        }
        self.store.delete(id)?;
        state.jobs.remove(index);
        Ok(())
    }

    /// Holds scheduling as well as running transfers; persists across restarts.
    pub async fn control_queue(&self, queue: Option<&str>, paused: bool) -> Result<()> {
        if queue.is_some_and(|q| q.trim().is_empty() || q.len() > 80) {
            bail!("Invalid queue name");
        }
        let mut state = self.inner.lock().await;
        let matches = |job: &Download| queue.is_none_or(|q| job.queue == q);
        if !paused
            && state.jobs.iter().any(|job| {
                matches(job)
                    && state
                        .active
                        .get(&job.id)
                        .is_some_and(|token| token.is_cancelled())
            })
        {
            bail!("Downloads are still saving their pause checkpoints. Try again shortly.");
        }
        self.store.update_settings(|settings| match queue {
            None => {
                settings.downloads_paused = paused;
                if !paused {
                    settings.paused_queues.clear();
                }
            }
            Some(name) => {
                settings.paused_queues.retain(|q| q != name);
                if paused {
                    settings.paused_queues.push(name.to_string());
                }
            }
        })?;
        let mut changed = Vec::new();
        for job in state.jobs.iter().filter(|job| matches(job)) {
            let mut next = job.clone();
            if paused && state.active.contains_key(&job.id) {
                next.status = Status::Pausing;
                next.speed = 0;
            } else if !paused && job.status == Status::Paused {
                next.status = if job.start_at.is_some_and(|time| time > crate::now()) {
                    Status::Scheduled
                } else {
                    Status::Queued
                };
                next.error = None;
            } else {
                continue;
            }
            changed.push(next);
        }
        self.store.save_many(&changed)?;
        for job in changed {
            if paused {
                if let Some(token) = state.active.get(&job.id) {
                    token.cancel();
                }
            }
            if let Some(current) = state.jobs.iter_mut().find(|j| j.id == job.id) {
                *current = job;
            }
        }
        Ok(())
    }

    pub async fn retry_failed(&self, queue: Option<&str>) -> Result<usize> {
        let mut state = self.inner.lock().await;
        let changed: Vec<_> = state
            .jobs
            .iter()
            .filter(|job| job.status == Status::Failed && queue.is_none_or(|q| job.queue == q))
            .map(|job| {
                let mut next = job.clone();
                next.status = Status::Queued;
                next.error = None;
                next
            })
            .collect();
        self.store.save_many(&changed)?;
        for job in &changed {
            if let Some(current) = state.jobs.iter_mut().find(|j| j.id == job.id) {
                *current = job.clone();
            }
        }
        Ok(changed.len())
    }

    /// Removes only the confirmed history entries, never files on disk.
    pub async fn clear_completed(&self, ids: &[String]) -> Result<usize> {
        if ids.len() > 10000 {
            bail!("Too many history entries in one request");
        }
        let mut state = self.inner.lock().await;
        let requested: std::collections::HashSet<_> = ids.iter().collect();
        let remove: Vec<_> = state
            .jobs
            .iter()
            .filter(|job| {
                job.status == Status::Completed
                    && requested.contains(&job.id)
                    && !state.active.contains_key(&job.id)
            })
            .map(|job| job.id.clone())
            .collect();
        self.store.delete_many(&remove)?;
        let removed: std::collections::HashSet<_> = remove.iter().collect();
        state.jobs.retain(|job| !removed.contains(&job.id));
        Ok(remove.len())
    }

    pub fn settings(&self) -> Result<Settings> {
        self.store.settings()
    }
    pub fn save_settings(&self, settings: &Settings) -> Result<()> {
        self.store.update_settings(|current| {
            let mut next = settings.clone();
            next.downloads_paused = current.downloads_paused;
            next.paused_queues = current.paused_queues.clone();
            next.saved_queues = current.saved_queues.clone();
            next.last_queue = current.last_queue.clone();
            if !next.saved_queues.contains(&next.default_queue) {
                next.default_queue = current.default_queue.clone();
            }
            if current.download_dir != next.download_dir {
                next.last_download_dir = None;
            }
            *current = next;
        })
    }

    pub fn completion_notices(&self) -> Result<Vec<String>> {
        self.store.pending_completions()
    }
    pub fn reset_settings(&self) -> Result<Settings> {
        self.store.update_settings(|current| {
            *current = Settings {
                saved_queues: current.saved_queues.clone(),
                paused_queues: current.paused_queues.clone(),
                downloads_paused: current.downloads_paused,
                ..Settings::default()
            };
        })?;
        self.store.settings()
    }
    pub fn acknowledge_completion(&self, id: &str, disable: bool) -> Result<()> {
        self.store.acknowledge_completion(id, disable)
    }
    pub fn queue_names(&self) -> Result<Vec<String>> {
        self.store.queue_names()
    }

    async fn checkpoint(&self, ids: &HashSet<String>) -> Result<HashSet<String>> {
        let mut state = self.inner.lock().await;
        if ids
            .iter()
            .any(|id| !state.jobs.iter().any(|job| job.id == *id))
        {
            bail!("A selected download is no longer available");
        }
        let running: HashSet<_> = state
            .jobs
            .iter()
            .filter(|job| ids.contains(&job.id) && job.status == Status::Downloading)
            .map(|j| j.id.clone())
            .collect();
        let changed: Vec<_> = state
            .jobs
            .iter()
            .filter(|job| ids.contains(&job.id) && state.active.contains_key(&job.id))
            .map(|job| {
                let mut next = job.clone();
                next.status = Status::Pausing;
                next.speed = 0;
                next
            })
            .collect();
        self.store.save_many(&changed)?;
        for job in changed {
            if let Some(token) = state.active.get(&job.id) {
                token.cancel();
            }
            if let Some(current) = state.jobs.iter_mut().find(|j| j.id == job.id) {
                *current = job;
            }
        }
        drop(state);
        for _ in 0..400 {
            if !self
                .inner
                .lock()
                .await
                .active
                .keys()
                .any(|id| ids.contains(id))
            {
                return Ok(running);
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        bail!("Downloads are still saving their checkpoints. Try again shortly.")
    }

    fn resume_edited(&self, jobs: &mut [Download], running: &HashSet<String>) -> Result<()> {
        let settings = self.store.settings()?;
        for job in jobs {
            if running.contains(&job.id)
                && job.status == Status::Paused
                && !settings.downloads_paused
                && !settings.paused_queues.contains(&job.queue)
                && !self.suspended.load(Ordering::SeqCst)
            {
                job.status = Status::Queued;
            }
        }
        Ok(())
    }

    pub async fn edit_queue(self: &Arc<Self>, edit: QueueEdit) -> Result<()> {
        let manager = self.clone();
        tokio::spawn(async move {
            let _serial = manager.changes.lock().await;
            manager.store.validate_queue_edit(&edit)?;
            manager.changing.store(true, Ordering::SeqCst);
            let _gate = ChangeGate(&manager.changing);
            let running = if let QueueEdit::Delete { name, .. } = &edit {
                let ids = manager
                    .inner
                    .lock()
                    .await
                    .jobs
                    .iter()
                    .filter(|j| j.queue == *name)
                    .map(|j| j.id.clone())
                    .collect();
                manager.checkpoint(&ids).await?
            } else {
                HashSet::new()
            };
            let mut state = manager.inner.lock().await;
            let mut jobs = manager.store.edit_queue(&edit)?;
            manager.resume_edited(&mut jobs, &running)?;
            manager.store.save_many(&jobs)?;
            state.jobs = jobs;
            Ok::<_, anyhow::Error>(())
        })
        .await
        .context("Queue update stopped unexpectedly")?
    }

    pub async fn move_downloads(self: &Arc<Self>, ids: Vec<String>, target: String) -> Result<()> {
        let manager = self.clone();
        tokio::spawn(async move {
            let _serial = manager.changes.lock().await;
            if ids.is_empty() || ids.len() > 1000 {
                bail!("Select 1–1000 downloads");
            }
            if !manager.store.queue_names()?.contains(&target) {
                bail!("Choose an existing destination queue");
            }
            let ids: HashSet<_> = ids.into_iter().collect();
            {
                let state = manager.inner.lock().await;
                if ids
                    .iter()
                    .any(|id| !state.jobs.iter().any(|job| job.id == *id))
                {
                    bail!("A selected download is no longer available");
                }
                if state
                    .jobs
                    .iter()
                    .filter(|job| ids.contains(&job.id))
                    .all(|job| job.queue == target)
                {
                    return Ok(());
                }
            }
            manager.changing.store(true, Ordering::SeqCst);
            let _gate = ChangeGate(&manager.changing);
            let running = manager.checkpoint(&ids).await?;
            let mut state = manager.inner.lock().await;
            let mut jobs: Vec<_> = state
                .jobs
                .iter()
                .filter(|job| ids.contains(&job.id))
                .cloned()
                .collect();
            for job in &mut jobs {
                job.queue = target.clone();
            }
            manager.resume_edited(&mut jobs, &running)?;
            manager.store.save_many(&jobs)?;
            for job in jobs {
                if let Some(current) = state.jobs.iter_mut().find(|j| j.id == job.id) {
                    *current = job;
                }
            }
            Ok::<_, anyhow::Error>(())
        })
        .await
        .context("Download move stopped unexpectedly")?
    }

    pub async fn set_download_limits(
        self: &Arc<Self>,
        id: String,
        connections: Option<usize>,
        speed: Option<u64>,
    ) -> Result<()> {
        if connections.is_some_and(|n| !(1..=16).contains(&n))
            || speed.is_some_and(|n| n > 1_000_000_000)
        {
            bail!("Invalid download limits");
        }
        let manager = self.clone();
        tokio::spawn(async move {
            let _serial = manager.changes.lock().await;
            let job = manager.get(&id).await?;
            if job.status == Status::Completed {
                bail!("This download is already complete");
            }
            if job.media.is_some() {
                bail!("Streaming connections and rate limits cannot be changed");
            }
            manager.changing.store(true, Ordering::SeqCst);
            let _gate = ChangeGate(&manager.changing);
            let ids = HashSet::from([id.clone()]);
            let running = manager.checkpoint(&ids).await?;
            let mut state = manager.inner.lock().await;
            let job = state
                .jobs
                .iter_mut()
                .find(|j| j.id == id)
                .context("Download not found")?;
            let mut changed = vec![job.clone()];
            changed[0].connection_limit = connections;
            changed[0].speed_limit_kib = speed;
            manager.resume_edited(&mut changed, &running)?;
            manager.store.save_many(&changed)?;
            *job = changed.remove(0);
            Ok::<_, anyhow::Error>(())
        })
        .await
        .context("Download settings update stopped unexpectedly")?
    }

    pub(crate) async fn update(&self, id: &str, edit: impl FnOnce(&mut Download)) -> Result<()> {
        let mut state = self.inner.lock().await;
        let job = state
            .jobs
            .iter_mut()
            .find(|j| j.id == id)
            .context("Download not found")?;
        edit(job);
        job.downloaded = job.segments.iter().map(|s| s.downloaded).sum();
        self.store.save(job)
    }

    pub(crate) async fn progress(
        &self,
        id: &str,
        index: usize,
        downloaded: u64,
        complete: bool,
    ) -> Result<()> {
        let mut state = self.inner.lock().await;
        let job = state
            .jobs
            .iter_mut()
            .find(|j| j.id == id)
            .context("Download not found")?;
        let part = job.segments.get_mut(index).context("Segment not found")?;
        part.downloaded = downloaded;
        part.complete = complete;
        job.downloaded = job.segments.iter().map(|s| s.downloaded).sum();
        let total = job.downloaded;
        self.store.save(job)?;
        if let Some((instant, previous)) = state.samples.get_mut(id) {
            let elapsed = instant.elapsed().as_secs_f64();
            if elapsed >= 0.4 {
                let speed = (total.saturating_sub(*previous) as f64 / elapsed) as u64;
                *instant = Instant::now();
                *previous = total;
                if let Some(job) = state.jobs.iter_mut().find(|j| j.id == id) {
                    job.speed = speed;
                }
            }
        }
        Ok(())
    }

    /// Stop scheduling and wait for every active transfer to flush its checkpoint.
    pub async fn prepare_update(&self) -> Result<()> {
        self.suspended.store(true, Ordering::SeqCst);
        {
            let state = self.inner.lock().await;
            for token in state.active.values() {
                token.cancel();
            }
        }
        for _ in 0..400 {
            if self.inner.lock().await.active.is_empty() {
                return Ok(());
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        self.cancel_update();
        bail!("Downloads are still saving. Try the update again shortly.")
    }

    pub fn cancel_update(&self) {
        self.suspended.store(false, Ordering::SeqCst);
    }

    pub async fn shutdown(&self) {
        self.stop.cancel();
        {
            let state = self.inner.lock().await;
            for token in state.active.values() {
                token.cancel();
            }
        }
        for _ in 0..200 {
            if self.inner.lock().await.active.is_empty() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
    }
}

struct ChangeGate<'a>(&'a AtomicBool);
impl Drop for ChangeGate<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}
