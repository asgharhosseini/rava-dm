use rava_core::{AddRequest, Manager, MediaKind, MediaRequest, Settings, Status};
use std::{
    collections::HashMap,
    process::Command,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::Duration,
};

fn ffmpeg(args: &[&str]) {
    assert!(Command::new("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"])
        .args(args)
        .status()
        .unwrap()
        .success());
}

#[tokio::test]
async fn observed_split_hls_and_dash_capture_has_both_tracks_and_waits_for_confirmation() {
    if !rava_core::media_available() {
        eprintln!("Optional real media fixture requires FFmpeg/FFprobe on PATH");
        return;
    }
    let root = tempfile::tempdir().unwrap();
    let p = |name: &str| root.path().join(name).to_string_lossy().into_owned();
    let (video, audio, hls, _dash) = (
        p("video.mp4"),
        p("audio.m4a"),
        p("clear.m3u8"),
        p("clear.mpd"),
    );
    ffmpeg(&[
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=160x90:rate=10",
        "-t",
        "2",
        "-an",
        "-c:v",
        "libx264",
        "-g",
        "10",
        &video,
    ]);
    // Audio is digital silence, never music or third-party media.
    ffmpeg(&[
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=stereo",
        "-t",
        "2",
        "-c:a",
        "aac",
        &audio,
    ]);
    ffmpeg(&[
        "-i",
        &video,
        "-i",
        &audio,
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-c",
        "copy",
        "-hls_time",
        "1",
        "-hls_playlist_type",
        "vod",
        "-hls_segment_filename",
        &p("seg-%03d.ts"),
        &hls,
    ]);
    assert!(Command::new("ffmpeg")
        .current_dir(root.path())
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-i",
            &video,
            "-i",
            &audio,
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-c",
            "copy",
            "-f",
            "dash",
            "clear.mpd"
        ])
        .status()
        .unwrap()
        .success());
    let mut files = HashMap::new();
    for entry in std::fs::read_dir(root.path()).unwrap() {
        let entry = entry.unwrap();
        if entry.path().is_file() {
            files.insert(
                entry.file_name().to_string_lossy().into_owned(),
                std::fs::read(entry.path()).unwrap(),
            );
        }
    }
    let requests = Arc::new(AtomicUsize::new(0));
    files.insert(
        "protected.m3u8".into(),
        b"#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key\"\n#EXTINF:2,\nseg-000.ts\n#EXT-X-ENDLIST"
            .to_vec(),
    );
    let key_requests = Arc::new(AtomicUsize::new(0));
    let keys = key_requests.clone();
    let count = requests.clone();
    let app = axum::Router::new().route(
        "/{*name}",
        axum::routing::get(
            move |axum::extract::Path(name): axum::extract::Path<String>| {
                let data = files.get(&name).cloned();
                if name == "key" {
                    keys.fetch_add(1, Ordering::SeqCst);
                }
                count.fetch_add(1, Ordering::SeqCst);
                async move {
                    match data {
                        Some(body) => (
                            axum::http::StatusCode::OK,
                            [(
                                "Content-Type",
                                if name.ends_with(".m3u8") {
                                    "application/vnd.apple.mpegurl"
                                } else if name.ends_with(".mpd") {
                                    "application/dash+xml"
                                } else {
                                    "application/octet-stream"
                                },
                            )],
                            body,
                        ),
                        None => (
                            axum::http::StatusCode::NOT_FOUND,
                            [("Content-Type", "text/plain")],
                            vec![],
                        ),
                    }
                }
            },
        ),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let manager = Manager::open(&root.path().join("data")).unwrap();
    manager
        .save_settings(&Settings {
            download_dir: root.path().join("outputs"),
            categorize: false,
            ..Default::default()
        })
        .unwrap();
    for (name, kind, url, audio_url) in [
        (
            "split",
            MediaKind::Split,
            format!("{base}/video.mp4"),
            Some(format!("{base}/audio.m4a")),
        ),
        ("hls", MediaKind::Hls, format!("{base}/clear.m3u8"), None),
        ("dash", MediaKind::Dash, format!("{base}/clear.mpd"), None),
    ] {
        let request = AddRequest {
            url,
            filename: Some(format!("{name}.mkv")),
            media: Some(MediaRequest { kind, audio_url }),
            speed_limit_kib: Some(0),
            ..Default::default()
        };
        let prior = requests.load(Ordering::SeqCst);
        let item = manager.prepare(request.clone()).unwrap();
        rava_core::preview_metadata(&request, &manager.settings().unwrap())
            .await
            .unwrap();
        assert_eq!(
            requests.load(Ordering::SeqCst),
            prior,
            "No media GET before confirmation"
        );
        manager.confirm(&item.id, request, false, None).unwrap();
        manager.start();
        let job = tokio::time::timeout(Duration::from_secs(30), async {
            loop {
                if let Some(job) = manager.list().await.into_iter().find(|j| {
                    j.filename == format!("{name}.mkv")
                        && matches!(j.status, Status::Completed | Status::Failed)
                }) {
                    break job;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        })
        .await
        .unwrap();
        assert_eq!(
            job.status,
            Status::Completed,
            "{}",
            job.error.unwrap_or_default()
        );
        assert!(!job.resumable);
        let result = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "json",
            ])
            .arg(job.directory.join(&job.filename))
            .output()
            .unwrap();
        assert!(result.status.success());
        let streams: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
        let types: Vec<_> = streams["streams"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["codec_type"].as_str().unwrap())
            .collect();
        assert!(types.contains(&"video") && types.contains(&"audio"));
    }
    let protected = AddRequest {
        url: format!("{base}/protected.m3u8"),
        filename: Some("protected.mkv".into()),
        media: Some(MediaRequest {
            kind: MediaKind::Hls,
            audio_url: None,
        }),
        ..Default::default()
    };
    let item = manager.prepare(protected.clone()).unwrap();
    manager.confirm(&item.id, protected, false, None).unwrap();
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            if let Some(job) = manager
                .list()
                .await
                .into_iter()
                .find(|j| j.filename == "protected.mkv" && j.status == Status::Failed)
            {
                assert!(job.error.unwrap().contains("Encrypted/protected"));
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(key_requests.load(Ordering::SeqCst), 0);
    assert!(!root.path().join("outputs/protected.mkv").exists());
    manager.shutdown().await;
    server.abort();
}

#[test]
fn streaming_requests_validate_audio_scheme_and_output_container() {
    let settings = Settings::default();
    let mut request = AddRequest {
        url: "https://example.com/video".into(),
        filename: Some("video.mkv".into()),
        media: Some(MediaRequest {
            kind: MediaKind::Split,
            audio_url: Some("file:///private/audio".into()),
        }),
        ..Default::default()
    };
    assert!(rava_core::make_download(request.clone(), &settings).is_err());
    request.media.as_mut().unwrap().audio_url = Some("https://example.com/audio".into());
    assert!(rava_core::make_download(request.clone(), &settings).is_ok());
    request.filename = Some("video.exe".into());
    assert!(rava_core::make_download(request, &settings).is_err());
}
