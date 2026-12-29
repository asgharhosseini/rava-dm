use crate::{transfer, AddRequest, Download, Settings, Status, Store};
use anyhow::{bail, Context, Result};
use fs2::FileExt;
use std::{
    collections::HashMap,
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
        let settings = self.store.settings()?;
        let mut state = self.inner.lock().await;
        if self.suspended.load(Ordering::SeqCst) {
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
                    if let Err(error) = engine.store.save(job) {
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

    pub fn settings(&self) -> Result<Settings> {
        self.store.settings()
    }
    pub fn save_settings(&self, settings: &Settings) -> Result<()> {
        let mut settings = settings.clone();
        if self.store.settings()?.download_dir != settings.download_dir {
            settings.last_download_dir = None;
        }
        self.store.save_settings(&settings)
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
