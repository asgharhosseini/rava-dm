use axum::{
    body::Body,
    http::{header, Method, Request, Response},
    routing::any,
    Router,
};
use rava_core::{preview_metadata, AddRequest, Manager, Status, Store};
use sha2::{Digest, Sha256};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

const QUERY: &str = "opaque=a%2Fb%20C&x=a+b&x=a%20b&empty=&";
const AGENT: &str = "Rava-Owned-HTTP-Fixture/1.0";
const REFERER: &str = "https://page.example.test/watch?v=fixture";
const PAYLOAD: &[u8] = b"Rava owned test bytes";

#[tokio::test]
async fn review_and_transfer_preserve_the_same_url_and_browser_context() {
    let seen = Arc::new(Mutex::new(Vec::new()));
    let requests = seen.clone();
    let app = Router::new().route(
        "/file",
        any(move |req: Request<Body>| {
            let requests = requests.clone();
            async move {
                let context_ok = req.uri().query() == Some(QUERY)
                    && req
                        .headers()
                        .get(header::USER_AGENT)
                        .and_then(|v| v.to_str().ok())
                        == Some(AGENT)
                    && req
                        .headers()
                        .get(header::REFERER)
                        .and_then(|v| v.to_str().ok())
                        == Some(REFERER);
                requests
                    .lock()
                    .unwrap()
                    .push((req.method().clone(), context_ok));
                if !context_ok {
                    return Response::builder().status(403).body(Body::empty()).unwrap();
                }
                let response = Response::builder()
                    .header(header::CONTENT_TYPE, "application/octet-stream")
                    .header(header::ETAG, "\"owned-fixture-v1\"");
                if req.method() == Method::HEAD {
                    return response
                        .header(header::CONTENT_LENGTH, PAYLOAD.len())
                        .body(Body::empty())
                        .unwrap();
                }
                let range = req
                    .headers()
                    .get(header::RANGE)
                    .and_then(|v| v.to_str().ok())
                    .unwrap();
                let (start, end) = range
                    .strip_prefix("bytes=")
                    .unwrap()
                    .split_once('-')
                    .unwrap();
                let (start, end): (usize, usize) = (start.parse().unwrap(), end.parse().unwrap());
                response
                    .status(206)
                    .header(header::CONTENT_LENGTH, end - start + 1)
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {start}-{end}/{}", PAYLOAD.len()),
                    )
                    .body(Body::from(PAYLOAD[start..=end].to_vec()))
                    .unwrap()
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let temp = tempfile::tempdir().unwrap();
    let manager = Manager::open(&temp.path().join("data")).unwrap();
    let request = AddRequest {
        url: format!("{base}/file?{QUERY}"),
        filename: Some("owned-fixture.bin".into()),
        directory: Some(temp.path().join("files")),
        user_agent: Some(AGENT.into()),
        referer: Some(REFERER.into()),
        ..Default::default()
    };
    let intake = manager.prepare(request.clone()).unwrap();
    let without_agent = AddRequest {
        user_agent: None,
        ..request.clone()
    };
    let denied = preview_metadata(&without_agent, &manager.settings().unwrap())
        .await
        .unwrap();
    assert!(denied
        .warning
        .as_deref()
        .is_some_and(|warning| warning.contains("HTTP 403")));
    let preview = preview_metadata(&intake.request, &manager.settings().unwrap())
        .await
        .unwrap();
    assert!(preview.warning.is_none(), "{:?}", preview.warning);
    assert_eq!(preview.size, Some(PAYLOAD.len() as u64));
    assert_eq!(preview.final_url, request.url);
    assert!(manager.list().await.is_empty());
    let accepted = manager
        .confirm(&intake.id, intake.request, false, preview.size)
        .unwrap();
    let id = accepted.download_id.unwrap();
    let persisted = Store::open(&temp.path().join("data"))
        .unwrap()
        .list()
        .unwrap()
        .into_iter()
        .find(|job| job.id == id)
        .unwrap();
    assert_eq!(persisted.url, request.url);
    assert_eq!(persisted.user_agent, request.user_agent);
    assert_eq!(persisted.referer, request.referer);
    manager.start();
    let finished = tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            if let Ok(job) = manager.get(&id).await {
                if matches!(job.status, Status::Completed | Status::Failed) {
                    break job;
                }
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(finished.status, Status::Completed, "{:?}", finished.error);
    assert_eq!(
        std::fs::read(finished.directory.join(finished.filename)).unwrap(),
        PAYLOAD
    );
    assert_eq!(
        finished.sha256,
        Some(format!("{:x}", Sha256::digest(PAYLOAD)))
    );
    let requests = seen.lock().unwrap().clone();
    assert_eq!(
        requests
            .iter()
            .filter(|(method, _)| *method == Method::HEAD)
            .count(),
        2
    );
    assert_eq!(
        requests
            .iter()
            .filter(|(method, _)| *method == Method::GET)
            .count(),
        2
    );
    assert_eq!(requests.first(), Some(&(Method::HEAD, false)));
    assert!(requests
        .iter()
        .skip(1)
        .all(|(_, same_context)| *same_context));
    manager.shutdown().await;
    server.abort();
}
