#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod extension_setup;
mod files;
mod updater;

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
    pending: Vec<rava_core::Intake>,
    completions: Vec<String>,
    queues: Vec<String>,
}

#[tauri::command]
async fn snapshot(engine: State<'_, Engine>) -> CommandResult<Snapshot> {
    Ok(Snapshot {
        downloads: engine.list().await,
        settings: engine.settings().map_err(|e| e.to_string())?,
        version: env!("CARGO_PKG_VERSION"),
        pending: engine.pending().map_err(|e| e.to_string())?,
        completions: engine.completion_notices().map_err(|e| e.to_string())?,
        queues: engine.queue_names().map_err(|e| e.to_string())?,
    })
}

#[tauri::command]
async fn add_download(
    engine: State<'_, Engine>,
    request: AddRequest,
) -> CommandResult<rava_core::Intake> {
    engine.prepare(request).map_err(|e| e.to_string())
}

#[tauri::command]
async fn preview_download(
    engine: State<'_, Engine>,
    request: AddRequest,
) -> CommandResult<rava_core::PreviewInfo> {
    let settings = engine.settings().map_err(|e| e.to_string())?;
    rava_core::preview_metadata(&request, &settings)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn check_destination(
    engine: State<'_, Engine>,
    directory: std::path::PathBuf,
    filename: String,
    size: Option<u64>,
) -> CommandResult<rava_core::DestinationCheck> {
    let reserved = engine
        .list()
        .await
        .iter()
        .any(|d| d.directory == directory && d.filename == filename);
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = rava_core::check_destination(&directory, &filename, size, false)
            .map_err(|e| e.to_string())?;
        result.exists |= reserved;
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn confirm_intake(
    engine: State<'_, Engine>,
    id: String,
    request: AddRequest,
    remember: bool,
    size: Option<u64>,
) -> CommandResult<rava_core::Intake> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine
            .confirm(&id, request, remember, size)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn decline_intake(engine: State<'_, Engine>, id: String) -> CommandResult<rava_core::Intake> {
    engine.decline(&id).map_err(|e| e.to_string())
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
async fn control_queue(
    engine: State<'_, Engine>,
    queue: Option<String>,
    paused: bool,
) -> CommandResult<()> {
    engine
        .control_queue(queue.as_deref(), paused)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn retry_failed(engine: State<'_, Engine>, queue: Option<String>) -> CommandResult<usize> {
    engine
        .retry_failed(queue.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_completed(engine: State<'_, Engine>, ids: Vec<String>) -> CommandResult<usize> {
    engine
        .clear_completed(&ids)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_settings(engine: State<'_, Engine>, settings: Settings) -> CommandResult<()> {
    engine.save_settings(&settings).map_err(|e| e.to_string())
}

#[tauri::command]
fn reset_settings(engine: State<'_, Engine>) -> CommandResult<Settings> {
    engine.reset_settings().map_err(|e| e.to_string())
}

#[tauri::command]
fn acknowledge_completion(
    engine: State<'_, Engine>,
    id: String,
    disable: bool,
) -> CommandResult<()> {
    engine
        .acknowledge_completion(&id, disable)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn edit_queue(engine: State<'_, Engine>, edit: rava_core::QueueEdit) -> CommandResult<()> {
    engine
        .inner()
        .clone()
        .edit_queue(edit)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn move_downloads(
    engine: State<'_, Engine>,
    ids: Vec<String>,
    target: String,
) -> CommandResult<()> {
    engine
        .inner()
        .clone()
        .move_downloads(ids, target)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_download_limits(
    engine: State<'_, Engine>,
    id: String,
    connections: Option<usize>,
    speed: Option<u64>,
) -> CommandResult<()> {
    engine
        .inner()
        .clone()
        .set_download_limits(id, connections, speed)
        .await
        .map_err(|e| e.to_string())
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
        "releases" => "https://github.com/asgharhosseini/rava-dm/releases",
        _ => return Err("Unknown external link".into()),
    };
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn register_browser_host(
    app: tauri::AppHandle,
    browser: String,
    extension_id: String,
) -> CommandResult<String> {
    if !["chrome", "edge", "brave", "chromium", "opera", "firefox"].contains(&browser.as_str()) {
        return Err("Unknown browser".into());
    }
    if browser != "firefox"
        && (extension_id.len() != 32 || !extension_id.chars().all(|c| ('a'..='p').contains(&c)))
    {
        return Err("Copy the 32-letter extension ID from your browser".into());
    }
    let path = app
        .path()
        .resolve_external_bin("rava-native")
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut command = std::process::Command::new(path);
        command.args(["--register", "--browser", &browser]);
        if browser != "firefox" {
            command.args(["--extension-id", &extension_id]);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let output = command
            .output()
            .map_err(|e| format!("Cannot run the bundled browser host: {e}"))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::Updates::default())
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
            preview_download,
            check_destination,
            confirm_intake,
            decline_intake,
            control_download,
            control_queue,
            retry_failed,
            clear_completed,
            replace_url,
            save_settings,
            reset_settings,
            acknowledge_completion,
            edit_queue,
            move_downloads,
            set_download_limits,
            files::open_file,
            files::open_with,
            open_folder,
            open_external,
            register_browser_host,
            extension_setup::extension_setup_status,
            extension_setup::extension_setup_dismiss,
            extension_setup::extension_setup_prepare,
            extension_setup::extension_setup_open,
            updater::check_update,
            updater::install_update,
            updater::cancel_update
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
