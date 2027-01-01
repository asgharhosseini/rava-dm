use rava_core::{
    available_filename, make_download, preview_metadata, safe_filename, suggest_filename,
    AddRequest, NamingMode, Settings,
};
use tempfile::TempDir;

fn request() -> AddRequest {
    AddRequest {
        url: "https://example.test/videoplayback".into(),
        page_title: Some("آموزش کاربردی Rust".into()),
        ..Default::default()
    }
}

#[test]
fn smart_names_keep_meaningful_originals_and_honor_user_edits() {
    let settings = Settings::default();
    assert_eq!(
        suggest_filename(&request(), &settings, Some("video.bin"), Some("video/mp4")),
        "آموزش کاربردی Rust.mp4"
    );
    assert_eq!(
        suggest_filename(
            &request(),
            &settings,
            Some("Course introduction.mp4"),
            Some("video/mp4")
        ),
        "Course introduction.mp4"
    );
    let mut explicit = request();
    explicit.filename = Some("My chosen name.webm".into());
    assert_eq!(
        suggest_filename(
            &explicit,
            &settings,
            Some("download.bin"),
            Some("video/mp4")
        ),
        "My chosen name.webm"
    );
    explicit.filename_is_suggestion = true;
    assert_eq!(
        suggest_filename(
            &explicit,
            &settings,
            Some("download.bin"),
            Some("video/mp4")
        ),
        "آموزش کاربردی Rust.mp4"
    );
    let page = Settings {
        naming_mode: NamingMode::PageTitle,
        ..settings.clone()
    };
    assert_eq!(
        suggest_filename(&request(), &page, Some("meaningful.mp4"), Some("video/mp4")),
        "آموزش کاربردی Rust.mp4"
    );
    let original = Settings {
        naming_mode: NamingMode::Original,
        ..settings
    };
    assert_eq!(
        suggest_filename(&request(), &original, Some("video.mp4"), Some("video/mp4")),
        "video.mp4"
    );
}

#[test]
fn portable_unicode_names_keep_extensions_and_collision_suffixes() {
    let root = TempDir::new().unwrap();
    let mut req = request();
    req.page_title = Some(format!("{} : lesson?", "درس ".repeat(100)));
    let name = suggest_filename(&req, &Settings::default(), None, Some("video/webm"));
    assert!(name.len() <= 180 && name.ends_with(".webm"));
    assert!(!name.contains([':', '?', '/']));
    std::fs::write(root.path().join(&name), b"existing").unwrap();
    let next = available_filename(root.path(), &name, &[]).unwrap();
    assert!(next.ends_with(" (1).webm") && next.len() <= 180);
    assert_ne!(next, name);
    assert_eq!(std::fs::read(root.path().join(&name)).unwrap(), b"existing");
    assert_eq!(safe_filename("CON.mp4"), "download_CON_mp4");
    assert!(safe_filename(&format!("{}.mp4", "a".repeat(500))).ends_with(".mp4"));
    assert!(!safe_filename("lesson\u{202e}video.mp4").contains('\u{202e}'));
    req.url = "https://example.test/ce1d9eb0-06d4-4570-aa10-de435eeab264.mp4".into();
    req.page_title = Some("Page title".into());
    assert_eq!(
        suggest_filename(&req, &Settings::default(), None, None),
        "Page title.mp4"
    );
    req.page_title = Some("x".repeat(8193));
    assert!(make_download(req, &Settings::default()).is_err());
}

#[tokio::test]
async fn head_metadata_uses_titles_for_generic_video_and_never_fetches_a_body() {
    use axum::{
        http::{header, HeaderMap},
        routing::head,
        Router,
    };
    let app = Router::new().route(
        "/videoplayback",
        head(|| async {
            let mut headers = HeaderMap::new();
            headers.insert(header::CONTENT_TYPE, "video/mp4".parse().unwrap());
            headers.insert(
                header::CONTENT_DISPOSITION,
                "attachment; filename=videoplayback".parse().unwrap(),
            );
            headers
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let mut req = request();
    req.url = format!("http://{address}/videoplayback");
    req.media_title = Some("Media title".into());
    let preview = preview_metadata(&req, &Settings::default()).await.unwrap();
    assert_eq!(preview.filename, "Media title.mp4");
    assert_eq!(preview.category, "Video");
    req.filename = Some("Edited.mp4".into());
    assert_eq!(
        preview_metadata(&req, &Settings::default())
            .await
            .unwrap()
            .filename,
        "Edited.mp4"
    );
    server.abort();
}
