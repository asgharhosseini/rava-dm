use anyhow::{bail, Context, Result};
use rava_core::{data_directory, AddRequest, Store};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{self, Read, Write};

mod register;

const MAX_MESSAGE: usize = 64 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    allowed_origins: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Message {
    #[serde(rename = "type")]
    kind: String,
    url: Option<String>,
    filename: Option<String>,
    filename_is_suggestion: Option<bool>,
    page_title: Option<String>,
    media_title: Option<String>,
    referer: Option<String>,
    user_agent: Option<String>,
    id: Option<String>,
    capture: Option<bool>,
    media: Option<rava_core::MediaRequest>,
}

fn dispatch(store: &Store, value: Value) -> Result<Value> {
    let message: Message = serde_json::from_value(value).context("Invalid message fields")?;
    match message.kind.as_str() {
        "ping" => Ok(
            json!({"ok": true, "version": env!("CARGO_PKG_VERSION"), "capabilities":["download-preview-v1", "media-capture-v1", "smart-names-v1"], "media_available": rava_core::media_available()}),
        ),
        "prepare" => {
            if message.media.is_some() && !rava_core::media_available() {
                bail!("FFmpeg is required for separate audio/video and HLS/DASH. Install FFmpeg and restart Rava and Chrome.");
            }
            let item = store.prepare_intake(
                AddRequest {
                    url: message.url.context("URL is required")?,
                    filename: message.filename,
                    filename_is_suggestion: message.filename_is_suggestion.unwrap_or(false),
                    page_title: message.page_title,
                    media_title: message.media_title,
                    referer: message.referer,
                    user_agent: message.user_agent,
                    media: message.media,
                    ..Default::default()
                },
                message.capture.unwrap_or(false),
            )?;
            if std::env::var_os("RAVA_DATA_DIR").is_none() {
                if let Ok(exe) = std::env::current_exe() {
                    let app = exe.with_file_name(if cfg!(windows) { "rava.exe" } else { "rava" });
                    if app.is_file() {
                        let mut command = std::process::Command::new(app);
                        command
                            .stdin(std::process::Stdio::null())
                            .stdout(std::process::Stdio::null())
                            .stderr(std::process::Stdio::null());
                        #[cfg(windows)]
                        {
                            use std::os::windows::process::CommandExt;
                            command.creation_flags(0x08000000);
                        }
                        let _ = command.spawn();
                    }
                }
            }
            Ok(
                json!({"ok":true,"id":item.id,"state":item.state,"expires_at":item.expires_at,"filename":item.request.filename.unwrap_or_else(||"download".into())}),
            )
        }
        "status" | "commit" | "activate" | "abort" => {
            let id = message.id.context("Request ID is required")?;
            if uuid_check(&id).is_err() {
                bail!("Invalid request ID");
            }
            let item = if message.kind == "status" {
                store.intake_status(&id)?
            } else {
                store.change_intake(&id, &message.kind)?
            };
            Ok(
                json!({"ok":true,"id":item.id,"state":item.state,"download_id":item.download_id,"expires_at":item.expires_at}),
            )
        }
        "add" => bail!("Update Rava Connect to 0.3.0 to confirm downloads before starting"),
        _ => bail!("Unknown command"),
    }
}

fn uuid_check(id: &str) -> Result<()> {
    if id.len() != 36 || !id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        bail!("Invalid request ID");
    }
    Ok(())
}

fn main() -> Result<()> {
    let root = data_directory()?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|s| s == "--register") {
        return register::run(&args, &root);
    }
    let config: Config = serde_json::from_slice(
        &std::fs::read(root.join("native-host.json"))
            .context("Register the Rava native host first")?,
    )?;
    // Chromium supplies the origin first; Firefox supplies its extension ID after the manifest path.
    if !args.iter().any(|arg| config.allowed_origins.contains(arg)) {
        bail!("Browser extension origin is not allowed");
    }
    let store = Store::open(&root)?;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    loop {
        let mut length = [0u8; 4];
        match input.read_exact(&mut length) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(error) => return Err(error.into()),
        }
        let size = u32::from_ne_bytes(length) as usize;
        if size == 0 || size > MAX_MESSAGE {
            bail!("Message exceeds size limit");
        }
        let mut bytes = vec![0u8; size];
        input.read_exact(&mut bytes)?;
        let result = serde_json::from_slice(&bytes)
            .map_err(anyhow::Error::from)
            .and_then(|message| dispatch(&store, message));
        let response = match result {
            Ok(value) => value,
            Err(error) => json!({"ok": false, "error": error.to_string()}),
        };
        let payload = serde_json::to_vec(&response)?;
        output.write_all(&(payload.len() as u32).to_ne_bytes())?;
        output.write_all(&payload)?;
        output.flush()?;
    }
    Ok(())
}
