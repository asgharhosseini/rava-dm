use crate::Engine;
use serde::Serialize;
use std::{sync::Mutex, time::Duration};
use tauri::{ipc::Channel, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio_util::sync::CancellationToken;

#[derive(Default)]
pub struct Updates {
    pending: Mutex<Option<Update>>,
    running: Mutex<Option<CancellationToken>>,
}
impl Updates {
    pub fn is_running(&self) -> bool {
        self.running
            .lock()
            .map(|value| value.is_some())
            .unwrap_or(true)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    version: String,
    current_version: String,
    notes: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    phase: &'static str,
    downloaded: u64,
    total: Option<u64>,
}

#[tauri::command]
pub async fn check_update(
    app: tauri::AppHandle,
    state: State<'_, Updates>,
) -> Result<Option<Metadata>, String> {
    if state.running.lock().unwrap().is_some() {
        return Err("An update is already running".into());
    }
    let update = app
        .updater_builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let metadata = update.as_ref().map(|u| Metadata {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone().unwrap_or_default(),
    });
    // The endpoint is fixed in the signed application. No URL/key comes from JS.
    *state.pending.lock().unwrap() = update;
    Ok(metadata)
}

#[tauri::command]
pub fn cancel_update(state: State<'_, Updates>) {
    if let Some(token) = state.running.lock().unwrap().as_ref() {
        token.cancel();
    }
}

#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    state: State<'_, Updates>,
    on_event: Channel<Progress>,
) -> Result<(), String> {
    let token = CancellationToken::new();
    {
        let mut running = state.running.lock().unwrap();
        if running.is_some() {
            return Err("An update is already running".into());
        }
        *running = Some(token.clone());
    }
    let result = install(&app, &state, &token, on_event).await;
    *state.running.lock().unwrap() = None;
    app.state::<Engine>().cancel_update();
    result
}

async fn install(
    app: &tauri::AppHandle,
    state: &Updates,
    token: &CancellationToken,
    events: Channel<Progress>,
) -> Result<(), String> {
    let mut update = state
        .pending
        .lock()
        .unwrap()
        .take()
        .ok_or("Check for updates first")?;
    update.timeout = Some(Duration::from_secs(600));
    let mut downloaded = 0u64;
    // download() verifies the official Minisign signature before returning bytes.
    let bytes = tokio::select! {
        _ = token.cancelled() => return Err("Update cancelled".into()),
        result = update.download(|chunk, total| {
            downloaded = downloaded.saturating_add(chunk as u64);
            let _ = events.send(Progress { phase: "downloading", downloaded, total });
        }, || {}) => result.map_err(|e| e.to_string())?
    };
    if token.is_cancelled() {
        return Err("Update cancelled".into());
    }
    let _ = events.send(Progress {
        phase: "saving",
        downloaded,
        total: Some(downloaded),
    });
    app.state::<Engine>()
        .prepare_update()
        .await
        .map_err(|e| e.to_string())?;
    if token.is_cancelled() {
        return Err("Update cancelled".into());
    }
    let _ = events.send(Progress {
        phase: "installing",
        downloaded,
        total: Some(downloaded),
    });
    update.install(bytes).map_err(|e| e.to_string())?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tauri_plugin_updater::UpdaterBuilder;
    fn builder() -> UpdaterBuilder {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let mut settings = config["plugins"]["updater"].clone();
        // Local test HTTP only. Production keeps HTTPS and the embedded public key.
        settings["dangerousInsecureTransportProtocol"] = json!(true);
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context
            .config_mut()
            .plugins
            .0
            .insert("updater".into(), settings);
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap();
        app.updater_builder()
            .target("test")
            .executable_path("test/app")
    }
    fn manifest(version: &str) -> serde_json::Value {
        json!({ "version": version, "platforms": { "test": {
            "url": "https://example.invalid/rava", "signature": include_str!("../../tests/fixtures/update-payload.txt.sig").trim()
        }}})
    }
    #[test]
    fn signatures_versions_and_platforms_are_checked_by_the_official_updater() {
        let updater = builder().build().unwrap();
        let update = updater.restore_update(manifest("9.9.9")).unwrap().unwrap();
        let bytes = include_bytes!("../../tests/fixtures/update-payload.txt");
        update.verify(bytes).unwrap();
        assert!(update.verify(b"corrupt").is_err());
        let wrong_version = updater.restore_update(manifest("9.9.8")).unwrap().unwrap();
        assert!(wrong_version.verify(bytes).is_err());
        assert!(updater.restore_update(manifest("0.0.0")).unwrap().is_none());
        let wrong_platform = builder().target("unsupported-platform").build().unwrap();
        assert!(wrong_platform.restore_update(manifest("9.9.9")).is_err());
    }
    #[tokio::test]
    async fn malformed_and_rate_limited_feeds_fail_safely() {
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::TcpListener,
        };
        for (status, body) in [("429 Too Many Requests", ""), ("200 OK", "broken json")] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let endpoint = format!("http://{}/latest.json", listener.local_addr().unwrap());
            tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buffer = [0; 4096];
                let _ = socket.read(&mut buffer).await;
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            });
            assert!(builder()
                .no_proxy()
                .timeout(Duration::from_secs(2))
                .endpoints(vec![endpoint.parse().unwrap()])
                .unwrap()
                .build()
                .unwrap()
                .check()
                .await
                .is_err());
        }
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/latest.json", listener.local_addr().unwrap());
        drop(listener);
        assert!(builder()
            .no_proxy()
            .timeout(Duration::from_secs(2))
            .endpoints(vec![endpoint.parse().unwrap()])
            .unwrap()
            .build()
            .unwrap()
            .check()
            .await
            .is_err());
    }
}
