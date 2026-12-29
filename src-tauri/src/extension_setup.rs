use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

const ID: &str = "pflndnpfhbbcdhpfedfhcflboddfpojp";

#[derive(Default, Deserialize, Serialize)]
struct Choice {
    decision: String,
    next_prompt: u64,
    prepared: bool,
}
fn marker() -> Result<PathBuf, String> {
    Ok(rava_core::data_directory()
        .map_err(|e| e.to_string())?
        .join("chrome-setup.json"))
}
fn read() -> Result<Choice, String> {
    let path = marker()?;
    if !path.exists() {
        return Ok(Choice::default());
    }
    serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}
fn save(choice: &Choice) -> Result<(), String> {
    // Persist choices atomically; an interrupted write must not become consent.
    let path = marker()?;
    let temporary = path.with_extension("tmp");
    std::fs::write(
        &temporary,
        serde_json::to_vec(choice).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    std::fs::rename(temporary, path).map_err(|e| e.to_string())
}
fn directory() -> Result<PathBuf, String> {
    if let Some(root) = std::env::var_os("RAVA_DATA_DIR") {
        return Ok(PathBuf::from(root).join("Extensions/Chrome"));
    }
    #[cfg(windows)]
    {
        Ok(
            PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("Local app data is unavailable")?)
                .join("Rava/Extensions/Chrome"),
        )
    }
    #[cfg(not(windows))]
    Ok(rava_core::data_directory()
        .map_err(|e| e.to_string())?
        .join("Extensions/Chrome"))
}
fn chrome() -> Option<PathBuf> {
    #[cfg(windows)]
    for (variable, suffix) in [
        ("PROGRAMFILES", "Google/Chrome/Application/chrome.exe"),
        ("PROGRAMFILES(X86)", "Google/Chrome/Application/chrome.exe"),
        ("LOCALAPPDATA", "Google/Chrome/Application/chrome.exe"),
    ] {
        if let Some(root) = std::env::var_os(variable) {
            let path = PathBuf::from(root).join(suffix);
            if path.is_file() {
                return Some(path);
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let system = PathBuf::from("/Applications/Google Chrome.app");
        if system.is_dir() {
            return Some(system);
        }
        if let Some(home) = std::env::var_os("HOME") {
            let path = PathBuf::from(home).join("Applications/Google Chrome.app");
            if path.is_dir() {
                return Some(path);
            }
        }
    }
    None
}
#[derive(Serialize)]
pub struct SetupStatus {
    should_prompt: bool,
    chrome_available: bool,
}
#[tauri::command]
pub fn extension_setup_status() -> Result<SetupStatus, String> {
    let choice = read()?;
    Ok(SetupStatus {
        should_prompt: choice.decision != "never"
            && !choice.prepared
            && choice.next_prompt <= rava_core::now(),
        chrome_available: chrome().is_some(),
    })
}
#[tauri::command]
pub fn extension_setup_dismiss(decision: String) -> Result<(), String> {
    if !["later", "never"].contains(&decision.as_str()) {
        return Err("Invalid setup choice".into());
    }
    save(&Choice {
        decision,
        next_prompt: rava_core::now() + 24 * 3600,
        prepared: false,
    })
}
fn copy(source: &Path, target: &Path) -> Result<(), String> {
    std::fs::create_dir_all(target).map_err(|e| e.to_string())?;
    for entry in std::fs::read_dir(source).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if kind.is_symlink() {
            return Err("Unexpected symbolic link in bundled extension".into());
        }
        if kind.is_dir() {
            copy(&entry.path(), &target.join(entry.file_name()))?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), target.join(entry.file_name()))
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn extension_setup_prepare(
    app: tauri::AppHandle,
    consent: bool,
) -> Result<String, String> {
    if !consent {
        return Err("Explicit consent is required before preparing the Chrome extension".into());
    }
    if chrome().is_none() {
        return Err("Install Google Chrome, then retry from Browser extension settings".into());
    }
    let source = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("chrome-extension");
    if !source.join("manifest.json").is_file() {
        return Err(
            "The bundled Chrome extension is missing. Reinstall Rava using its installer.".into(),
        );
    }
    let target = directory()?;
    let target_copy = target.clone();
    tauri::async_runtime::spawn_blocking(move || copy(&source, &target_copy))
        .await
        .map_err(|e| e.to_string())??;
    crate::register_browser_host(app, "chrome".into(), ID.into()).await?;
    save(&Choice {
        decision: "accepted".into(),
        next_prompt: 0,
        prepared: true,
    })?;
    Ok(target.to_string_lossy().into_owned())
}
#[tauri::command]
pub fn extension_setup_open(app: tauri::AppHandle, target: String) -> Result<(), String> {
    let choice = read()?;
    if !choice.prepared || choice.decision != "accepted" {
        return Err("Confirm extension setup first".into());
    }
    if target == "folder" {
        return app
            .opener()
            .open_path(directory()?.to_string_lossy(), None::<&str>)
            .map_err(|e| e.to_string());
    }
    if target != "chrome" {
        return Err("Unknown setup target".into());
    }
    let path = chrome().ok_or("Google Chrome is not installed")?;
    #[cfg(windows)]
    let mut command = std::process::Command::new(path);
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("/usr/bin/open");
        c.arg("-a").arg(path);
        c
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = std::process::Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
        .arg("chrome://extensions/")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
