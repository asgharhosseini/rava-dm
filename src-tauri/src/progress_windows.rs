use crate::{CommandResult, Engine};
use std::{collections::HashSet, sync::Arc, time::Duration};
use tauri::{AppHandle, Manager as _, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[derive(Default)]
pub struct ProgressWindows {
    creation: tokio::sync::Mutex<()>,
}

async fn open(app: &AppHandle, engine: &Engine, id: &str, focus: bool) -> CommandResult<()> {
    let registry = app.state::<ProgressWindows>();
    let _creation = registry.creation.lock().await;
    let job = engine.get(id).await.map_err(|e| e.to_string())?;
    let label = format!("transfer-{}", job.id);
    if let Some(window) = app.get_webview_window(&label) {
        window.show().map_err(|e| e.to_string())?;
        if focus {
            window.set_focus().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let settings = engine.settings().map_err(|e| e.to_string())?;
    WebviewWindowBuilder::new(
        app,
        &label,
        WebviewUrl::App(format!("index.html?download={}", job.id).into()),
    )
    .title(format!(
        "Rava — {}",
        job.filename.chars().take(90).collect::<String>()
    ))
    .inner_size(460.0, 430.0)
    .min_inner_size(360.0, 320.0)
    .focused(focus)
    .always_on_top(settings.progress_always_on_top)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn open_progress_window(
    app: AppHandle,
    engine: State<'_, Engine>,
    id: String,
) -> CommandResult<()> {
    open(&app, engine.inner(), &id, true).await
}

#[tauri::command]
pub fn close_progress_window(window: WebviewWindow) -> CommandResult<()> {
    if !window.label().starts_with("transfer-") {
        return Err("Only a transfer window can close itself".into());
    }
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_progress_window_on_top(window: WebviewWindow, value: bool) -> CommandResult<()> {
    if !window.label().starts_with("transfer-") {
        return Err("Only a transfer window can change this option".into());
    }
    window.set_always_on_top(value).map_err(|e| e.to_string())
}

pub fn monitor(app: AppHandle, engine: &Engine) {
    let weak = Arc::downgrade(engine);
    tauri::async_runtime::spawn(async move {
        let mut active = HashSet::new();
        loop {
            tokio::time::sleep(Duration::from_millis(400)).await;
            let Some(engine) = weak.upgrade() else {
                break;
            };
            let jobs = engine.list().await;
            let current: HashSet<_> = jobs
                .iter()
                .filter(|j| j.status == rava_core::Status::Downloading)
                .map(|j| j.id.clone())
                .collect();
            if engine.settings().is_ok_and(|s| s.progress_auto_open) {
                for id in current.difference(&active) {
                    if let Err(error) = open(&app, &engine, id, false).await {
                        eprintln!("Cannot show transfer window: {error}");
                    }
                }
            }
            active = current;
        }
    });
}
