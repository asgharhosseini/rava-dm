#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rava_core::{AddRequest, Download, Manager, Settings};
use serde::Serialize;
use std::sync::Arc;
use tauri::{Manager as _, State};
use tauri_plugin_opener::OpenerExt;

type Engine = Arc<Manager>;
type CommandResult<T> = Result<T, String>;

#[derive(Serialize)]
struct Snapshot {
    downloads: Vec<Download>,
    settings: Settings,
    version: &'static str,
}

#[tauri::command]
async fn snapshot(engine: State<'_, Engine>) -> CommandResult<Snapshot> {
    Ok(Snapshot {
        downloads: engine.list().await,
        settings: engine.settings().map_err(|e| e.to_string())?,
        version: env!("CARGO_PKG_VERSION"),
    })
}

#[tauri::command]
async fn add_download(engine: State<'_, Engine>, request: AddRequest) -> CommandResult<Download> {
    engine.add(request).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn control_download(
    engine: State<'_, Engine>,
    id: String,
    action: String,
) -> CommandResult<()> {
    let result = match action.as_str() {
        "pause" => engine.pause(&id).await,
        "resume" => engine.resume(&id).await,
        "remove" => engine.remove(&id).await,
        _ => return Err("Unknown download action".into()),
    };
    result.map_err(|e| e.to_string())
}

#[tauri::command]
async fn replace_url(engine: State<'_, Engine>, id: String, url: String) -> CommandResult<()> {
    engine
        .replace_url(&id, &url)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_settings(engine: State<'_, Engine>, settings: Settings) -> CommandResult<()> {
    engine.save_settings(&settings).map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_folder(
    app: tauri::AppHandle,
    engine: State<'_, Engine>,
    id: String,
) -> CommandResult<()> {
    let job = engine.get(&id).await.map_err(|e| e.to_string())?;
    if !job.directory.is_dir() {
        return Err("This folder has not been created yet".into());
    }
    app.opener()
        .open_path(job.directory.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external(app: tauri::AppHandle, target: String) -> CommandResult<()> {
    let url = match target.as_str() {
        "github" => rava_core::GITHUB_URL,
        "donate" => rava_core::DONATE_URL,
        _ => return Err("Unknown external link".into()),
    };
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

fn main() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let engine = Manager::open(&rava_core::data_directory()?)?;
            let engine_task = engine.clone();
            tauri::async_runtime::spawn(async move {
                engine_task.start();
            });
            app.manage(engine);
            use tauri::{
                menu::{Menu, MenuItem},
                tray::TrayIconBuilder,
            };
            let show = MenuItem::with_id(app, "show", "Open Rava", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Rava", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("Rava — Download Manager")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            add_download,
            control_download,
            replace_url,
            save_settings,
            open_folder,
            open_external
        ])
        .build(tauri::generate_context!());
    match result {
        Ok(app) => app.run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                let engine = app.state::<Engine>();
                tauri::async_runtime::block_on(engine.shutdown());
            }
        }),
        Err(error) => eprintln!("Rava could not start: {error}"),
    }
}
