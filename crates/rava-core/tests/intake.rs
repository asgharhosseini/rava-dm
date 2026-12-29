use rava_core::{
    check_destination, preview_metadata, AddRequest, IntakeState, Settings, Status, Store,
};
use tempfile::TempDir;

fn request(temp: &TempDir, name: &str) -> AddRequest {
    AddRequest {
        url: format!("https://example.test/{name}"),
        directory: Some(temp.path().join("files")),
        ..Default::default()
    }
}

#[test]
fn manual_confirmation_and_remembered_preferences_survive_reopen() {
    let temp = TempDir::new().unwrap();
    let store = Store::open(&temp.path().join("data")).unwrap();
    let item = store
        .prepare_intake(request(&temp, "first.zip"), false)
        .unwrap();
    assert!(store.list().unwrap().is_empty());
    let choice = AddRequest {
        filename: Some("chosen.zip".into()),
        queue: Some("Work".into()),
        paused: Some(true),
        connection_limit: Some(2),
        speed_limit_kib: Some(128),
        ..item.request.clone()
    };
    let result = store
        .confirm_intake(&item.id, choice, true, Some(12))
        .unwrap();
    assert_eq!(result.state, IntakeState::Activated);
    let jobs = store.list().unwrap();
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].status, Status::Paused);
    assert_eq!(jobs[0].filename, "chosen.zip");
    assert_eq!(jobs[0].connection_limit, Some(2));
    assert_eq!(jobs[0].speed_limit_kib, Some(128));
    drop(store);
    let store = Store::open(&temp.path().join("data")).unwrap();
    let config = store.settings().unwrap();
    assert_eq!(config.last_download_dir, Some(temp.path().join("files")));
    assert_eq!(config.last_queue, "Work");
    assert!(config.saved_queues.contains(&"Work".into()));
    assert!(store.pending_intakes().unwrap().is_empty());
}

#[test]
fn capture_requires_confirmation_commit_and_activation_exactly_once() {
    let temp = TempDir::new().unwrap();
    let store = Store::open(&temp.path().join("data")).unwrap();
    let item = store
        .prepare_intake(request(&temp, "capture.zip"), true)
        .unwrap();
    assert!(store.change_intake(&item.id, "commit").is_err());
    assert_eq!(
        store
            .confirm_intake(&item.id, item.request.clone(), false, None)
            .unwrap()
            .state,
        IntakeState::Ready
    );
    assert!(store.list().unwrap().is_empty());
    assert_eq!(
        store.change_intake(&item.id, "commit").unwrap().state,
        IntakeState::Committed
    );
    assert!(store.list().unwrap().is_empty());
    let accepted = store.change_intake(&item.id, "activate").unwrap();
    assert_eq!(
        store
            .change_intake(&item.id, "activate")
            .unwrap()
            .download_id,
        accepted.download_id
    );
    assert_eq!(
        store.change_intake(&item.id, "abort").unwrap().state,
        IntakeState::Activated
    );
    assert_eq!(store.list().unwrap().len(), 1);
}

#[test]
fn cancellation_expiry_and_stale_dialog_never_create_jobs() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("data");
    let store = Store::open(&root).unwrap();
    let item = store
        .prepare_intake(request(&temp, "cancel.zip"), true)
        .unwrap();
    store
        .confirm_intake(&item.id, item.request.clone(), false, None)
        .unwrap();
    store.change_intake(&item.id, "commit").unwrap();
    assert_eq!(
        store.change_intake(&item.id, "abort").unwrap().state,
        IntakeState::Declined
    );
    assert!(store.change_intake(&item.id, "activate").is_err());
    let mut expired = store
        .prepare_intake(request(&temp, "expired.zip"), true)
        .unwrap();
    expired.expires_at = 0;
    rusqlite::Connection::open(root.join("rava.db"))
        .unwrap()
        .execute(
            "UPDATE intake SET payload=?1 WHERE id=?2",
            rusqlite::params![serde_json::to_string(&expired).unwrap(), expired.id],
        )
        .unwrap();
    assert_eq!(
        store.intake_status(&expired.id).unwrap().state,
        IntakeState::Expired
    );
    assert!(store
        .confirm_intake(&expired.id, expired.request, false, None)
        .is_err());
    assert!(store.list().unwrap().is_empty());
}

#[test]
fn lost_browser_finish_is_recoverable_without_automatic_download() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("data");
    let store = Store::open(&root).unwrap();
    let item = store
        .prepare_intake(request(&temp, "recover.zip"), true)
        .unwrap();
    store
        .confirm_intake(&item.id, item.request.clone(), false, None)
        .unwrap();
    let mut committed = store.change_intake(&item.id, "commit").unwrap();
    committed.expires_at = 0;
    rusqlite::Connection::open(root.join("rava.db"))
        .unwrap()
        .execute(
            "UPDATE intake SET payload=?1 WHERE id=?2",
            rusqlite::params![serde_json::to_string(&committed).unwrap(), committed.id],
        )
        .unwrap();
    drop(store);
    let store = Store::open(&root).unwrap();
    assert!(store.list().unwrap().is_empty());
    assert_eq!(
        store.pending_intakes().unwrap()[0].state,
        IntakeState::Committed
    );
    assert_eq!(
        store
            .confirm_intake(&item.id, item.request, false, None)
            .unwrap()
            .state,
        IntakeState::Activated
    );
}

#[test]
fn destination_checks_do_not_overwrite_files_and_reject_invalid_paths() {
    let temp = TempDir::new().unwrap();
    std::fs::write(temp.path().join("existing.zip"), b"keep").unwrap();
    assert!(
        check_destination(temp.path(), "existing.zip", None, false)
            .unwrap()
            .exists
    );
    assert!(check_destination(std::path::Path::new("relative"), "a.zip", None, false).is_err());
    assert!(check_destination(temp.path(), "../escape.zip", None, false).is_err());
    assert!(check_destination(&temp.path().join("existing.zip"), "a.zip", None, false).is_err());
    assert!(check_destination(temp.path(), "a.zip", Some(u64::MAX), false).is_err());
    let store = Store::open(&temp.path().join("data")).unwrap();
    let mut req = request(&temp, "existing.zip");
    req.directory = Some(temp.path().to_path_buf());
    let item = store.prepare_intake(req, false).unwrap();
    assert!(store
        .confirm_intake(&item.id, item.request, false, Some(4))
        .is_err());
    assert_eq!(
        std::fs::read(temp.path().join("existing.zip")).unwrap(),
        b"keep"
    );
}

#[tokio::test]
async fn metadata_uses_head_only_and_supports_unicode_names_and_unknown_size() {
    use axum::{
        body::Body,
        http::{Method, StatusCode},
        response::Response,
        routing::any,
        Router,
    };
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };
    let gets = Arc::new(AtomicUsize::new(0));
    let count = gets.clone();
    let app = Router::new()
        .route(
            "/file",
            any(move |method: Method| {
                let count = count.clone();
                async move {
                    if method != Method::HEAD {
                        count.fetch_add(1, Ordering::SeqCst);
                    }
                    Response::builder()
                        .header("Content-Length", "123")
                        .header("Content-Type", "application/zip")
                        .header(
                            "Content-Disposition",
                            "attachment; filename*=UTF-8''%D9%81%D8%A7%DB%8C%D9%84.zip",
                        )
                        .body(Body::empty())
                        .unwrap()
                }
            }),
        )
        .route("/unknown", any(|| async { StatusCode::METHOD_NOT_ALLOWED }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let info = preview_metadata(
        &AddRequest {
            url: format!("{base}/file"),
            ..Default::default()
        },
        &Settings::default(),
    )
    .await
    .unwrap();
    assert_eq!(info.filename, "فایل.zip");
    assert_eq!(info.size, Some(123));
    assert_eq!(gets.load(Ordering::SeqCst), 0);
    let info = preview_metadata(
        &AddRequest {
            url: format!("{base}/unknown"),
            ..Default::default()
        },
        &Settings::default(),
    )
    .await
    .unwrap();
    assert!(info.size.is_none());
    assert!(info.warning.is_some());
    task.abort();
}
