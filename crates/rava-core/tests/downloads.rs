use axum::{
    body::{Body, Bytes},
    extract::State,
    http::{header, HeaderMap, Request, Response, StatusCode},
    routing::get,
    Router,
};
use rava_core::{AddRequest, Download, Manager, Status, Store};
use sha2::{Digest, Sha256};
use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tempfile::TempDir;

struct Server {
    base: String,
    version: Arc<AtomicUsize>,
    ranges: Arc<Mutex<Vec<u64>>>,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Clone)]
struct ServerState {
    version: Arc<AtomicUsize>,
    ranges: Arc<Mutex<Vec<u64>>>,
    retries: Arc<AtomicUsize>,
}

fn payload(version: usize) -> Vec<u8> {
    (0..(3 * 1024 * 1024 + 17))
        .map(|n| ((n % 251) as u8).wrapping_add(version as u8))
        .collect()
}

async fn handler(
    State(state): State<ServerState>,
    headers: HeaderMap,
    request: Request<Body>,
) -> Response<Body> {
    let path = request.uri().path();
    let version = state.version.load(Ordering::SeqCst);
    if path == "/retry" && state.retries.fetch_add(1, Ordering::SeqCst) == 0 {
        return Response::builder()
            .status(429)
            .header("retry-after", "0")
            .body(Body::empty())
            .unwrap();
    }
    if path == "/empty" {
        return if headers.contains_key(header::RANGE) {
            Response::builder()
                .status(416)
                .header("content-range", "bytes */0")
                .body(Body::empty())
                .unwrap()
        } else {
            Response::builder()
                .header("content-length", "0")
                .body(Body::empty())
                .unwrap()
        };
    }
    let data = payload(version);
    let size = data.len();
    let mut start = 0;
    let mut end = size - 1;
    let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let ranged = range.is_some() && !["/ignore", "/chunked"].contains(&path);
    if ranged {
        let parts = range
            .unwrap()
            .strip_prefix("bytes=")
            .unwrap()
            .split_once('-')
            .unwrap();
        start = parts.0.parse().unwrap();
        end = parts.1.parse().unwrap();
        if start > end || end >= size {
            return Response::builder().status(416).body(Body::empty()).unwrap();
        }
        state.ranges.lock().unwrap().push(start as u64);
    }
    let mut response = Response::builder().header("etag", format!("\"v{version}\""));
    if ranged {
        response = response.status(StatusCode::PARTIAL_CONTENT).header(
            "content-range",
            format!(
                "bytes {}-{end}/{size}",
                if path == "/bad-range" {
                    start + 1
                } else {
                    start
                }
            ),
        );
    }
    if path != "/chunked" {
        response = response.header("content-length", (end - start + 1).to_string());
    }
    let body_data = Arc::new(data[start..=end].to_vec());
    let slow = path == "/slow";
    let body = Body::from_stream(futures_util::stream::unfold(
        (body_data, 0),
        move |(data, offset)| async move {
            if offset >= data.len() {
                return None;
            }
            if slow {
                tokio::time::sleep(Duration::from_millis(8)).await;
            }
            let next = (offset + 16 * 1024).min(data.len());
            let bytes = Bytes::copy_from_slice(&data[offset..next]);
            Some((Ok::<_, std::io::Error>(bytes), (data, next)))
        },
    ));
    response.body(body).unwrap()
}

async fn server() -> Server {
    let version = Arc::new(AtomicUsize::new(1));
    let ranges = Arc::new(Mutex::new(Vec::new()));
    let state = ServerState {
        version: version.clone(),
        ranges: ranges.clone(),
        retries: Arc::new(AtomicUsize::new(0)),
    };
    let app = Router::new().fallback(get(handler)).with_state(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    Server {
        base,
        version,
        ranges,
        task,
    }
}

async fn setup(
    server: &Server,
    path: &str,
    settings_edit: impl FnOnce(&mut rava_core::Settings),
) -> (TempDir, Arc<Manager>, Download) {
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    let mut settings = manager.settings().unwrap();
    settings.download_dir = temp.path().join("files");
    settings.categorize = false;
    settings.connections = 3;
    settings_edit(&mut settings);
    manager.save_settings(&settings).unwrap();
    let job = manager
        .add(AddRequest {
            url: format!("{}{path}", server.base),
            filename: Some("fixture.bin".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    manager.start();
    (temp, manager, job)
}

async fn wait_for(manager: &Manager, id: &str, predicate: impl Fn(&Download) -> bool) -> Download {
    tokio::time::timeout(Duration::from_secs(20), async {
        loop {
            let job = manager.get(id).await.unwrap();
            if predicate(&job) {
                return job;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("Download state timed out")
}

async fn terminal(manager: &Manager, id: &str) -> Download {
    wait_for(manager, id, |j| {
        matches!(j.status, Status::Completed | Status::Failed)
    })
    .await
}

#[tokio::test]
async fn segmented_download_is_byte_exact_and_native_intake_is_live() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/file", |_| {}).await;
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert!(finished.segments.len() > 1);
    let actual = std::fs::read(finished.directory.join(&finished.filename)).unwrap();
    assert_eq!(actual, payload(1));
    assert_eq!(
        finished.sha256.unwrap(),
        format!("{:x}", Sha256::digest(&actual))
    );
    let intake = Store::open(&_temp.path().join("data")).unwrap();
    let second = intake
        .enqueue(AddRequest {
            url: format!("{}/second", server.base),
            ..Default::default()
        })
        .unwrap();
    wait_for(&manager, &job.id, |j| j.status == Status::Completed).await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(
        terminal(&manager, &second.id).await.status,
        Status::Completed
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn ignoring_range_falls_back_to_one_connection() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/ignore", |_| {}).await;
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert!(!finished.resumable);
    assert_eq!(finished.segments.len(), 1);
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn unknown_size_stream_is_not_truncated() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/chunked", |_| {}).await;
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert_eq!(finished.total, None);
    assert_eq!(finished.downloaded as usize, payload(1).len());
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn durable_pause_reopens_and_continues_from_checkpoint() {
    let server = server().await;
    let (temp, manager, job) = setup(&server, "/slow", |s| s.connections = 1).await;
    wait_for(&manager, &job.id, |j| j.downloaded > 0).await;
    manager.pause(&job.id).await.unwrap();
    let paused = wait_for(&manager, &job.id, |j| j.status == Status::Paused).await;
    assert!(paused.downloaded > 0 && paused.downloaded < paused.total.unwrap());
    manager.shutdown().await;
    drop(manager);
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    assert_eq!(manager.get(&job.id).await.unwrap().status, Status::Paused);
    manager.resume(&job.id).await.unwrap();
    manager.start();
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        payload(1)
    );
    assert!(server
        .ranges
        .lock()
        .unwrap()
        .iter()
        .any(|offset| *offset > 0 && *offset < 1024 * 1024));
    manager.shutdown().await;
}

#[tokio::test]
async fn changed_etag_discards_old_bytes() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/slow", |s| s.connections = 1).await;
    wait_for(&manager, &job.id, |j| j.downloaded > 0).await;
    manager.pause(&job.id).await.unwrap();
    wait_for(&manager, &job.id, |j| j.status == Status::Paused).await;
    server.version.store(2, Ordering::SeqCst);
    manager.resume(&job.id).await.unwrap();
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        payload(2)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn update_suspension_saves_checkpoints_and_recovers_after_cancel() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/slow", |s| s.connections = 1).await;
    wait_for(&manager, &job.id, |j| j.downloaded > 0).await;
    manager.prepare_update().await.unwrap();
    assert_eq!(manager.get(&job.id).await.unwrap().status, Status::Paused);
    manager.resume(&job.id).await.unwrap();
    tokio::time::sleep(Duration::from_millis(650)).await;
    assert_eq!(manager.get(&job.id).await.unwrap().status, Status::Queued);
    manager.cancel_update();
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed);
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn incorrect_content_range_fails_without_publishing() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/bad-range", |_| {}).await;
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Failed);
    assert!(!finished.directory.join(finished.filename).exists());
    manager.shutdown().await;
}

#[tokio::test]
async fn checksum_mismatch_does_not_publish_a_file() {
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    let job = manager
        .add(AddRequest {
            url: format!("{}/file", server.base),
            directory: Some(temp.path().join("files")),
            expected_sha256: Some("0".repeat(64)),
            ..Default::default()
        })
        .await
        .unwrap();
    manager.start();
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Failed);
    assert!(finished.error.unwrap().contains("SHA-256 mismatch"));
    assert!(!finished.directory.join(finished.filename).exists());
    manager.shutdown().await;
}

#[tokio::test]
async fn atomic_publication_never_overwrites_an_existing_file() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/slow", |_| {}).await;
    std::fs::create_dir_all(&job.directory).unwrap();
    std::fs::write(job.directory.join(&job.filename), b"keep me").unwrap();
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Failed);
    assert_eq!(
        std::fs::read(job.directory.join(job.filename)).unwrap(),
        b"keep me"
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn rate_limited_response_is_retried() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/retry", |_| {}).await;
    assert_eq!(terminal(&manager, &job.id).await.status, Status::Completed);
    manager.shutdown().await;
}

#[tokio::test]
async fn scheduled_job_waits_and_duplicate_jobs_are_rejected() {
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    let request = AddRequest {
        url: format!("{}/file", server.base),
        directory: Some(temp.path().join("files")),
        start_at: Some(rava_core::now() + 2),
        ..Default::default()
    };
    let job = manager.add(request.clone()).await.unwrap();
    assert!(manager.add(request).await.is_err());
    assert!(Manager::open(&temp.path().join("data")).is_err());
    manager.start();
    assert_eq!(
        manager.get(&job.id).await.unwrap().status,
        Status::Scheduled
    );
    assert_eq!(terminal(&manager, &job.id).await.status, Status::Completed);
    manager.shutdown().await;
}

#[test]
fn untrusted_inputs_and_range_parsing_are_bounded() {
    use rava_core::{
        safe_filename,
        transfer::{parse_content_range, plan_segments},
        validate_url,
    };
    assert!(validate_url("file:///etc/passwd").is_err());
    assert!(validate_url("https://user:secret@example.com").is_err());
    assert!(!safe_filename("../../CON.txt").contains('/'));
    assert_ne!(safe_filename("CON.txt"), "CON.txt");
    assert!(safe_filename(&"ف".repeat(200)).len() <= 180);
    assert_eq!(parse_content_range("bytes 1-4/10"), Some((1, 4, 10)));
    assert_eq!(parse_content_range("bytes 1-10/10"), None);
    let plan = plan_segments(Some(1u64 << 40), true, 16);
    assert!(plan.len() <= 128);
    for pair in plan.windows(2) {
        assert_eq!(pair[0].end.unwrap() + 1, pair[1].start);
    }
    assert_eq!(plan.last().unwrap().end, Some((1u64 << 40) - 1));
}

#[tokio::test]
async fn empty_file_with_416_probe_is_valid() {
    let server = server().await;
    let (_temp, manager, job) = setup(&server, "/empty", |_| {}).await;
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert_eq!(
        std::fs::metadata(finished.directory.join(finished.filename))
            .unwrap()
            .len(),
        0
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn startup_reconciles_a_crash_after_publication() {
    let server = server().await;
    let (temp, manager, job) = setup(&server, "/file", |_| {}).await;
    let mut finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed);
    manager.shutdown().await;
    drop(manager);
    // Simulate the filesystem commit having happened immediately before the
    // process stopped, while SQLite still contains the publication intent.
    finished.status = Status::Downloading;
    Store::open(&temp.path().join("data"))
        .unwrap()
        .save(&finished)
        .unwrap();
    let reopened = Manager::open(&temp.path().join("data")).unwrap();
    assert_eq!(
        reopened.get(&job.id).await.unwrap().status,
        Status::Completed
    );
    reopened.shutdown().await;
}

#[tokio::test]
async fn queue_hold_checkpoints_active_jobs_blocks_new_jobs_and_survives_restart() {
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    let config_before_pause = manager.settings().unwrap();
    let request = |path: &str, queue: &str| AddRequest {
        url: format!("{}{path}", server.base),
        queue: Some(queue.into()),
        directory: Some(temp.path().join("files")),
        ..Default::default()
    };
    let a = manager.add(request("/slow", "Work")).await.unwrap();
    let b = manager.add(request("/other", "Other")).await.unwrap();
    manager.start();
    wait_for(&manager, &a.id, |j| j.downloaded > 0).await;
    manager.control_queue(Some("Work"), true).await.unwrap();
    wait_for(&manager, &a.id, |j| j.status == Status::Paused).await;
    assert_eq!(terminal(&manager, &b.id).await.status, Status::Completed);
    let later = manager.add(request("/later", "Work")).await.unwrap();
    // Saving a stale preferences form must not silently release a queue hold.
    manager.save_settings(&config_before_pause).unwrap();
    assert!(manager
        .settings()
        .unwrap()
        .paused_queues
        .contains(&"Work".into()));
    manager.shutdown().await;
    drop(manager);
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    manager.start();
    tokio::time::sleep(Duration::from_millis(650)).await;
    assert_eq!(manager.get(&a.id).await.unwrap().status, Status::Paused);
    assert_eq!(manager.get(&later.id).await.unwrap().status, Status::Queued);
    manager.control_queue(Some("Work"), false).await.unwrap();
    assert_eq!(terminal(&manager, &a.id).await.status, Status::Completed);
    assert_eq!(
        terminal(&manager, &later.id).await.status,
        Status::Completed
    );
    assert_eq!(
        std::fs::read(a.directory.join(a.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn global_hold_includes_future_jobs_and_resume_preserves_scheduled_times() {
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    manager.control_queue(None, true).await.unwrap();
    let queued = manager
        .add(AddRequest {
            url: format!("{}/file", server.base),
            directory: Some(temp.path().join("files")),
            ..Default::default()
        })
        .await
        .unwrap();
    let when = rava_core::now() + 120;
    let scheduled = manager
        .add(AddRequest {
            url: format!("{}/future", server.base),
            directory: Some(temp.path().join("files")),
            start_at: Some(when),
            ..Default::default()
        })
        .await
        .unwrap();
    manager.start();
    tokio::time::sleep(Duration::from_millis(650)).await;
    assert!(server.ranges.lock().unwrap().is_empty());
    assert_eq!(
        manager.get(&queued.id).await.unwrap().status,
        Status::Queued
    );
    manager
        .control_queue(Some("Main queue"), true)
        .await
        .unwrap();
    manager.control_queue(None, false).await.unwrap();
    assert!(manager.settings().unwrap().paused_queues.is_empty());
    assert!(!manager.settings().unwrap().downloads_paused);
    assert_eq!(
        terminal(&manager, &queued.id).await.status,
        Status::Completed
    );
    let scheduled = manager.get(&scheduled.id).await.unwrap();
    assert_eq!(scheduled.status, Status::Scheduled);
    assert_eq!(scheduled.start_at, Some(when));
    manager.shutdown().await;
}

#[tokio::test]
async fn completed_cleanup_preserves_files_unconfirmed_jobs_and_retry_respects_holds() {
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    let request = |path: &str| AddRequest {
        url: format!("{}{path}", server.base),
        directory: Some(temp.path().join("files")),
        ..Default::default()
    };
    let done = manager.add(request("/done")).await.unwrap();
    let keep = manager.add(request("/keep")).await.unwrap();
    let failed = manager.add(request("/bad-range")).await.unwrap();
    manager.start();
    assert_eq!(terminal(&manager, &done.id).await.status, Status::Completed);
    assert_eq!(terminal(&manager, &keep.id).await.status, Status::Completed);
    assert_eq!(terminal(&manager, &failed.id).await.status, Status::Failed);
    manager.control_queue(None, true).await.unwrap();
    assert_eq!(manager.retry_failed(None).await.unwrap(), 1);
    assert_eq!(
        manager
            .clear_completed(&[done.id.clone(), failed.id.clone()])
            .await
            .unwrap(),
        1
    );
    assert_eq!(
        manager
            .clear_completed(std::slice::from_ref(&done.id))
            .await
            .unwrap(),
        0
    );
    assert!(manager.get(&done.id).await.is_err());
    assert_eq!(
        manager.get(&keep.id).await.unwrap().status,
        Status::Completed
    );
    tokio::time::sleep(Duration::from_millis(400)).await;
    let failed = manager.get(&failed.id).await.unwrap();
    assert_eq!(failed.status, Status::Queued);
    assert!(failed.error.is_none());
    assert_eq!(
        std::fs::read(done.directory.join(done.filename)).unwrap(),
        payload(1)
    );
    assert_eq!(
        std::fs::read(keep.directory.join(keep.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn completion_notices_are_session_scoped_ordered_and_preference_is_durable() {
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("data");
    let manager = Manager::open(&root).unwrap();
    let request = |path: &str| AddRequest {
        url: format!("{}{path}", server.base),
        directory: Some(temp.path().join("files")),
        ..Default::default()
    };
    manager.start();
    let first = manager.add(request("/first")).await.unwrap();
    assert_eq!(
        terminal(&manager, &first.id).await.status,
        Status::Completed
    );
    let second = manager.add(request("/second")).await.unwrap();
    assert_eq!(
        terminal(&manager, &second.id).await.status,
        Status::Completed
    );
    assert_eq!(
        manager.completion_notices().unwrap(),
        vec![first.id.clone(), second.id.clone()]
    );
    // Opening the shared store from a native-host process must not clear notices.
    assert_eq!(
        Store::open(&root)
            .unwrap()
            .pending_completions()
            .unwrap()
            .len(),
        2
    );
    manager.acknowledge_completion(&first.id, false).unwrap();
    assert_eq!(
        manager.completion_notices().unwrap(),
        vec![second.id.clone()]
    );
    manager.acknowledge_completion(&second.id, true).unwrap();
    assert!(!manager.settings().unwrap().show_completion_dialogs);
    let third = manager.add(request("/third")).await.unwrap();
    assert_eq!(
        terminal(&manager, &third.id).await.status,
        Status::Completed
    );
    assert!(manager.completion_notices().unwrap().is_empty());
    let mut settings = manager.settings().unwrap();
    settings.show_completion_dialogs = true;
    manager.save_settings(&settings).unwrap();
    assert!(manager.completion_notices().unwrap().is_empty());
    let fourth = manager.add(request("/fourth")).await.unwrap();
    assert_eq!(
        terminal(&manager, &fourth.id).await.status,
        Status::Completed
    );
    assert_eq!(
        manager.completion_notices().unwrap(),
        vec![fourth.id.clone()]
    );
    manager.shutdown().await;
    drop(manager);
    let manager = Manager::open(&root).unwrap();
    assert!(manager.completion_notices().unwrap().is_empty());
    assert_eq!(manager.list().await.len(), 4);
    assert_eq!(
        std::fs::read(fourth.directory.join(fourth.filename)).unwrap(),
        payload(1)
    );
}

#[tokio::test]
async fn queue_edits_reassign_jobs_pending_reviews_holds_and_stale_preferences() {
    use rava_core::QueueEdit;
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    for name in ["Work", "Other"] {
        manager
            .edit_queue(QueueEdit::Create { name: name.into() })
            .await
            .unwrap();
    }
    assert!(manager
        .edit_queue(QueueEdit::Create {
            name: " work ".into()
        })
        .await
        .is_err());
    assert!(manager
        .edit_queue(QueueEdit::Create {
            name: "bad\nname".into()
        })
        .await
        .is_err());
    assert!(manager
        .edit_queue(QueueEdit::Delete {
            name: "Main queue".into(),
            target: Some("Other".into())
        })
        .await
        .is_err());
    let request = |path: &str| AddRequest {
        url: format!("{}{path}", server.base),
        directory: Some(temp.path().join("files")),
        queue: Some("Work".into()),
        paused: Some(true),
        ..Default::default()
    };
    let job = manager.add(request("/paused")).await.unwrap();
    let intake = manager.prepare(request("/pending")).unwrap();
    manager.control_queue(Some("Work"), true).await.unwrap();
    let mut stale = manager.settings().unwrap();
    stale.default_queue = "Work".into();
    manager.save_settings(&stale).unwrap();
    manager
        .edit_queue(QueueEdit::Rename {
            name: "Work".into(),
            new_name: "Research".into(),
        })
        .await
        .unwrap();
    assert_eq!(manager.get(&job.id).await.unwrap().queue, "Research");
    assert!(manager
        .settings()
        .unwrap()
        .paused_queues
        .contains(&"Research".into()));
    manager.save_settings(&stale).unwrap();
    assert_eq!(manager.settings().unwrap().default_queue, "Research");
    assert!(!manager.queue_names().unwrap().contains(&"Work".into()));
    assert!(manager
        .edit_queue(QueueEdit::Delete {
            name: "Research".into(),
            target: None
        })
        .await
        .is_err());
    manager
        .edit_queue(QueueEdit::Delete {
            name: "Research".into(),
            target: Some("Other".into()),
        })
        .await
        .unwrap();
    let moved = manager.get(&job.id).await.unwrap();
    assert_eq!(moved.queue, "Other");
    assert_eq!(moved.status, Status::Paused);
    assert_eq!(manager.settings().unwrap().default_queue, "Other");
    let pending = manager.pending().unwrap();
    assert_eq!(pending[0].request.queue.as_deref(), Some("Other"));
    // A review submitted from before both edits must not resurrect the old name.
    manager
        .confirm(&intake.id, intake.request, false, None)
        .unwrap();
    let stored = Store::open(&temp.path().join("data"))
        .unwrap()
        .list()
        .unwrap();
    assert!(stored.iter().all(|j| j.queue == "Other"));
    assert!(!manager.queue_names().unwrap().contains(&"Work".into()));
}

#[tokio::test]
async fn moving_and_changing_limits_checkpoint_running_jobs_and_keep_manual_pauses() {
    use rava_core::QueueEdit;
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    for name in ["Work", "Held"] {
        manager
            .edit_queue(QueueEdit::Create { name: name.into() })
            .await
            .unwrap();
    }
    let request = |path: &str, paused: bool| AddRequest {
        url: format!("{}{path}", server.base),
        directory: Some(temp.path().join("files")),
        queue: Some("Work".into()),
        paused: Some(paused),
        ..Default::default()
    };
    let active = manager.add(request("/slow", false)).await.unwrap();
    let paused = manager.add(request("/manual", true)).await.unwrap();
    manager.start();
    wait_for(&manager, &active.id, |j| j.downloaded > 0).await;
    manager.control_queue(Some("Held"), true).await.unwrap();
    manager
        .move_downloads(vec![active.id.clone(), paused.id.clone()], "Held".into())
        .await
        .unwrap();
    let moved = manager.get(&active.id).await.unwrap();
    assert_eq!(moved.status, Status::Paused);
    assert!(moved.downloaded > 0);
    assert_eq!(moved.queue, "Held");
    assert_eq!(
        manager.get(&paused.id).await.unwrap().status,
        Status::Paused
    );
    manager
        .move_downloads(vec![active.id.clone(), paused.id.clone()], "Work".into())
        .await
        .unwrap();
    assert_eq!(
        manager.get(&active.id).await.unwrap().status,
        Status::Paused
    );
    manager.resume(&active.id).await.unwrap();
    wait_for(&manager, &active.id, |j| j.status == Status::Downloading).await;
    manager
        .set_download_limits(active.id.clone(), Some(2), Some(0))
        .await
        .unwrap();
    let finished = terminal(&manager, &active.id).await;
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert_eq!(finished.connection_limit, Some(2));
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        payload(1)
    );
    manager
        .set_download_limits(paused.id.clone(), Some(1), Some(1024))
        .await
        .unwrap();
    assert_eq!(
        manager.get(&paused.id).await.unwrap().status,
        Status::Paused
    );
    assert!(manager
        .move_downloads(vec!["unknown".into()], "Work".into())
        .await
        .is_err());
    assert!(manager
        .set_download_limits(paused.id.clone(), Some(99), None)
        .await
        .is_err());
    manager.resume(&paused.id).await.unwrap();
    assert_eq!(
        terminal(&manager, &paused.id).await.status,
        Status::Completed
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn renaming_a_running_queue_does_not_restart_its_transfer() {
    use rava_core::QueueEdit;
    let server = server().await;
    let (temp, manager, job) = setup(&server, "/slow", |_| {}).await;
    manager
        .edit_queue(QueueEdit::Create {
            name: "Work".into(),
        })
        .await
        .unwrap();
    wait_for(&manager, &job.id, |j| j.downloaded > 0).await;
    // Move checkpoints once, then rename must preserve the active status.
    manager
        .move_downloads(vec![job.id.clone()], "Work".into())
        .await
        .unwrap();
    wait_for(&manager, &job.id, |j| j.status == Status::Downloading).await;
    manager
        .edit_queue(QueueEdit::Rename {
            name: "Work".into(),
            new_name: "Renamed".into(),
        })
        .await
        .unwrap();
    let current = manager.get(&job.id).await.unwrap();
    assert_eq!(current.queue, "Renamed");
    assert!(matches!(
        current.status,
        Status::Downloading | Status::Completed
    ));
    let finished = terminal(&manager, &job.id).await;
    assert_eq!(finished.status, Status::Completed);
    assert_eq!(
        std::fs::read(temp.path().join("files").join(finished.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn deleting_an_active_queue_checkpoints_to_a_held_destination_and_reset_keeps_holds() {
    use rava_core::QueueEdit;
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    for name in ["Work", "Held"] {
        manager
            .edit_queue(QueueEdit::Create { name: name.into() })
            .await
            .unwrap();
    }
    let job = manager
        .add(AddRequest {
            url: format!("{}/slow", server.base),
            queue: Some("Work".into()),
            directory: Some(temp.path().join("files")),
            ..Default::default()
        })
        .await
        .unwrap();
    manager.start();
    wait_for(&manager, &job.id, |j| j.downloaded > 0).await;
    manager.control_queue(Some("Held"), true).await.unwrap();
    manager
        .edit_queue(QueueEdit::Delete {
            name: "Work".into(),
            target: Some("Held".into()),
        })
        .await
        .unwrap();
    let moved = manager.get(&job.id).await.unwrap();
    assert_eq!(moved.queue, "Held");
    assert_eq!(moved.status, Status::Paused);
    assert!(moved.downloaded > 0);
    let mut preferences = manager.settings().unwrap();
    preferences.connections = 2;
    preferences.show_completion_dialogs = false;
    preferences.default_queue = "Held".into();
    manager.save_settings(&preferences).unwrap();
    manager.control_queue(None, true).await.unwrap();
    let reset = manager.reset_settings().unwrap();
    assert_eq!(
        reset.connections,
        rava_core::Settings::default().connections
    );
    assert!(reset.show_completion_dialogs);
    assert!(reset.downloads_paused);
    assert_eq!(reset.paused_queues, vec!["Held".to_string()]);
    assert_eq!(
        reset.saved_queues,
        vec!["Main queue".to_string(), "Held".to_string()]
    );
    assert_eq!(reset.default_queue, "Main queue");
    tokio::time::sleep(Duration::from_millis(400)).await;
    let held = manager.get(&job.id).await.unwrap();
    assert_eq!(held.status, Status::Paused);
    assert_eq!(held.downloaded, moved.downloaded);
    manager.control_queue(None, false).await.unwrap();
    let completed = terminal(&manager, &job.id).await;
    assert_eq!(completed.status, Status::Completed);
    assert_eq!(
        std::fs::read(completed.directory.join(completed.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn queue_limits_order_and_start_selected_keep_manual_pauses_and_other_holds() {
    use rava_core::{PauseReason, QueueOptions, QueueOrder};
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    manager.control_queue(None, true).await.unwrap();
    let request = |number, queue: &str, paused| AddRequest {
        url: format!("{}/slow?number={number}", server.base),
        directory: Some(temp.path().join("files")),
        queue: Some(queue.into()),
        paused: Some(paused),
        connection_limit: Some(1),
        ..Default::default()
    };
    let first = manager.add(request(1, "Work", false)).await.unwrap();
    let newest = manager.add(request(2, "Work", false)).await.unwrap();
    let manual = manager.add(request(3, "Work", true)).await.unwrap();
    let other = manager.add(request(4, "Other", false)).await.unwrap();
    manager
        .save_queue_options(
            "Work".into(),
            QueueOptions {
                max_downloads: Some(1),
                order: QueueOrder::Newest,
                schedule: None,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    let stale = manager.settings().unwrap();
    manager.start();
    manager.start_queue("Work").await.unwrap();
    wait_for(&manager, &newest.id, |j| j.downloaded > 0).await;
    assert_eq!(manager.get(&first.id).await.unwrap().status, Status::Queued);
    assert_eq!(manager.get(&other.id).await.unwrap().status, Status::Queued);
    assert!(manager
        .settings()
        .unwrap()
        .paused_queues
        .contains(&"Other".into()));
    assert_eq!(
        manager.get(&manual.id).await.unwrap().pause_reason,
        Some(PauseReason::Manual)
    );
    manager.save_settings(&stale).unwrap();
    assert_eq!(
        manager.settings().unwrap().queue_options["Work"].max_downloads,
        Some(1)
    );
    let mut max_active = 0;
    for _ in 0..400 {
        let jobs = manager.list().await;
        max_active = max_active.max(
            jobs.iter()
                .filter(|j| j.queue == "Work" && j.status == Status::Downloading)
                .count(),
        );
        if jobs
            .iter()
            .filter(|j| j.id == first.id || j.id == newest.id)
            .all(|j| j.status == Status::Completed)
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert_eq!(max_active, 1);
    assert_eq!(
        manager.get(&first.id).await.unwrap().status,
        Status::Completed
    );
    manager.control_queue(None, false).await.unwrap();
    assert_eq!(
        terminal(&manager, &other.id).await.status,
        Status::Completed
    );
    assert_eq!(
        manager.get(&manual.id).await.unwrap().status,
        Status::Paused
    );
    assert_eq!(
        std::fs::read(first.directory.join(first.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn queue_plan_checkpoints_at_stop_survives_restart_and_manual_start_overrides_it() {
    use rava_core::{PauseReason, QueueOptions, QueueSchedule};
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let data = temp.path().join("data");
    let manager = Manager::open(&data).unwrap();
    let request = |number, paused| AddRequest {
        url: format!("{}/slow?plan={number}", server.base),
        directory: Some(temp.path().join("files")),
        queue: Some("Plan".into()),
        paused: Some(paused),
        connection_limit: Some(1),
        speed_limit_kib: Some(1024),
        ..Default::default()
    };
    let job = manager.add(request(1, false)).await.unwrap();
    let manual = manager.add(request(2, true)).await.unwrap();
    let start = rava_core::now() + 2;
    manager
        .save_queue_options(
            "Plan".into(),
            QueueOptions {
                max_downloads: Some(1),
                schedule: Some(QueueSchedule {
                    enabled: true,
                    start_at: start,
                    stop_at: Some(start + 2),
                    started: false,
                    finished: false,
                }),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    manager.start();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(server.ranges.lock().unwrap().is_empty());
    wait_for(&manager, &job.id, |j| j.downloaded > 0).await;
    let paused = wait_for(&manager, &job.id, |j| j.status == Status::Paused).await;
    assert_eq!(paused.pause_reason, Some(PauseReason::Schedule));
    assert!(paused.downloaded > 0 && paused.downloaded < paused.total.unwrap());
    assert!(
        manager.settings().unwrap().queue_options["Plan"]
            .schedule
            .as_ref()
            .unwrap()
            .finished
    );
    manager.shutdown().await;
    drop(manager);
    let manager = Manager::open(&data).unwrap();
    manager.start();
    tokio::time::sleep(Duration::from_millis(450)).await;
    assert_eq!(
        manager.get(&job.id).await.unwrap().downloaded,
        paused.downloaded
    );
    manager.start_queue("Plan").await.unwrap();
    let completed = terminal(&manager, &job.id).await;
    assert_eq!(completed.status, Status::Completed);
    assert_eq!(
        manager.get(&manual.id).await.unwrap().status,
        Status::Paused
    );
    assert_eq!(
        std::fs::read(completed.directory.join(completed.filename)).unwrap(),
        payload(1)
    );
    manager.shutdown().await;
}

#[tokio::test]
async fn missed_queue_window_never_starts_late_and_profile_edits_follow_queue_names() {
    use rava_core::{QueueEdit, QueueOptions, QueueSchedule};
    let server = server().await;
    let temp = TempDir::new().unwrap();
    let data = temp.path().join("data");
    let manager = Manager::open(&data).unwrap();
    let job = manager
        .add(AddRequest {
            url: format!("{}/file", server.base),
            directory: Some(temp.path().join("files")),
            queue: Some("Work".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    let start = rava_core::now() + 1;
    let options = QueueOptions {
        max_downloads: Some(1),
        schedule: Some(QueueSchedule {
            enabled: true,
            start_at: start,
            stop_at: Some(start + 1),
            started: false,
            finished: false,
        }),
        ..Default::default()
    };
    manager
        .save_queue_options("Work".into(), options.clone())
        .await
        .unwrap();
    manager
        .edit_queue(QueueEdit::Rename {
            name: "Work".into(),
            new_name: "Research".into(),
        })
        .await
        .unwrap();
    assert!(manager
        .settings()
        .unwrap()
        .queue_options
        .contains_key("Research"));
    assert!(!manager
        .settings()
        .unwrap()
        .queue_options
        .contains_key("Work"));
    // The engine was not running during the whole window (sleep/restart analogue).
    tokio::time::sleep(Duration::from_secs(3)).await;
    manager.start();
    tokio::time::sleep(Duration::from_millis(450)).await;
    assert!(server.ranges.lock().unwrap().is_empty());
    assert_eq!(manager.get(&job.id).await.unwrap().status, Status::Queued);
    assert!(
        manager.settings().unwrap().queue_options["Research"]
            .schedule
            .as_ref()
            .unwrap()
            .finished
    );
    assert!(manager
        .save_queue_options(
            "Research".into(),
            QueueOptions {
                max_downloads: Some(99),
                ..Default::default()
            }
        )
        .await
        .is_err());
    manager
        .save_queue_options("Research".into(), options.clone())
        .await
        .unwrap();
    assert!(
        manager.settings().unwrap().queue_options["Research"]
            .schedule
            .as_ref()
            .unwrap()
            .finished
    );
    let mut expired = options;
    expired.schedule.as_mut().unwrap().start_at -= 1;
    assert!(manager
        .save_queue_options("Research".into(), expired)
        .await
        .is_err());
    manager.control_queue(Some("Research"), true).await.unwrap();
    assert!(
        !manager.settings().unwrap().queue_options["Research"]
            .schedule
            .as_ref()
            .unwrap()
            .enabled
    );
    manager
        .edit_queue(QueueEdit::Delete {
            name: "Research".into(),
            target: Some("Main queue".into()),
        })
        .await
        .unwrap();
    assert!(!manager
        .settings()
        .unwrap()
        .queue_options
        .contains_key("Research"));
    manager.shutdown().await;
}
