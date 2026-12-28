use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use std::path::Path;

const HOST: &str = "io.github.asgharhosseini.rava";
const FIREFOX_ID: &str = "rava@asgharhosseini.github.io";

pub fn run(args: &[String], root: &Path) -> Result<()> {
    let browser = args
        .iter()
        .position(|v| v == "--browser")
        .and_then(|i| args.get(i + 1))
        .context("Use --browser chrome|edge|brave|firefox|chromium|opera")?;
    if !["chrome", "edge", "brave", "firefox", "chromium", "opera"].contains(&browser.as_str()) {
        bail!("Unknown browser");
    }
    let id = if browser == "firefox" {
        FIREFOX_ID.to_string()
    } else {
        let id = args.iter().position(|v| v == "--extension-id").and_then(|i| args.get(i + 1)).context("Copy the 32-character ID from your browser's extensions page and pass --extension-id ID")?;
        if id.len() != 32 || !id.chars().all(|c| ('a'..='p').contains(&c)) {
            bail!("Invalid Chromium extension ID");
        }
        id.clone()
    };
    std::fs::create_dir_all(root)?;
    let origin = if browser == "firefox" {
        id.clone()
    } else {
        format!("chrome-extension://{id}/")
    };
    let config_file = root.join("native-host.json");
    let mut origins: Vec<String> = if config_file.exists() {
        let value: super::Config = serde_json::from_slice(&std::fs::read(&config_file)?)?;
        value.allowed_origins
    } else {
        Vec::new()
    };
    if !origins.contains(&origin) {
        origins.push(origin);
    }
    std::fs::write(
        &config_file,
        serde_json::to_vec_pretty(&json!({"allowed_origins": origins}))?,
    )?;
    let executable = std::env::current_exe()?.canonicalize()?;
    // Chromium rejects Windows extended-length prefixes in the manifest path.
    let executable = executable
        .to_string_lossy()
        .trim_start_matches("\\\\?\\")
        .to_string();
    let mut manifest = json!({"name": HOST, "description": "Rava Download Manager", "path": executable, "type": "stdio"});
    if browser == "firefox" {
        manifest["allowed_extensions"] = json!([id]);
    } else {
        manifest["allowed_origins"] = json!([format!("chrome-extension://{id}/")]);
    }
    write_manifest(browser, root, &manifest)?;
    println!("Rava native host registered for {browser}. Restart the extension and check its connection.");
    Ok(())
}

#[cfg(windows)]
fn write_manifest(browser: &str, root: &Path, manifest: &Value) -> Result<()> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let directory = root.join("native-manifests");
    std::fs::create_dir_all(&directory)?;
    let file = directory.join(format!("{HOST}-{browser}.json"));
    std::fs::write(&file, serde_json::to_vec_pretty(manifest)?)?;
    let vendor = match browser {
        "firefox" => "Mozilla\\NativeMessagingHosts",
        "edge" => "Microsoft\\Edge\\NativeMessagingHosts",
        "brave" => "BraveSoftware\\Brave-Browser\\NativeMessagingHosts",
        "chromium" => "Chromium\\NativeMessagingHosts",
        "opera" => "Google\\Chrome\\NativeMessagingHosts",
        _ => "Google\\Chrome\\NativeMessagingHosts",
    };
    let registry_path = format!("Software\\{vendor}\\{HOST}");
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(existing) = hkcu.open_subkey(&registry_path) {
        let current: String = existing.get_value("")?;
        if current != file.to_string_lossy() {
            bail!("A different Rava host is already registered; inspect it before replacing it");
        }
    }
    let (key, _) = hkcu.create_subkey(registry_path)?;
    key.set_value("", &file.to_string_lossy().to_string())?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn write_manifest(browser: &str, _root: &Path, manifest: &Value) -> Result<()> {
    let home = std::env::var_os("HOME").context("Cannot find your home directory")?;
    let vendor = match browser {
        "firefox" => "Mozilla",
        "edge" => "Microsoft Edge",
        "brave" => "BraveSoftware/Brave-Browser",
        "chromium" => "Chromium",
        "opera" => "com.operasoftware.Opera",
        _ => "Google/Chrome",
    };
    let directory = std::path::PathBuf::from(home)
        .join("Library/Application Support")
        .join(vendor)
        .join("NativeMessagingHosts");
    std::fs::create_dir_all(&directory)?;
    let file = directory.join(format!("{HOST}.json"));
    if file.exists() {
        let current: Value = serde_json::from_slice(&std::fs::read(&file)?)?;
        if current["path"] != manifest["path"] {
            bail!("A different Rava host is already registered; inspect it before replacing it");
        }
    }
    std::fs::write(&file, serde_json::to_vec_pretty(manifest)?)?;
    Ok(())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn write_manifest(_browser: &str, _root: &Path, _manifest: &Value) -> Result<()> {
    bail!("Host registration currently supports Windows and macOS")
}
