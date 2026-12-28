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
    referer: Option<String>,
    user_agent: Option<String>,
}

fn dispatch(store: &Store, value: Value) -> Result<Value> {
    let message: Message = serde_json::from_value(value).context("Invalid message fields")?;
    match message.kind.as_str() {
        "ping" => Ok(json!({"ok": true, "version": env!("CARGO_PKG_VERSION")})),
        "add" => {
            let job = store.enqueue(AddRequest {
                url: message.url.context("URL is required")?,
                filename: message.filename,
                referer: message.referer,
                user_agent: message.user_agent,
                ..Default::default()
            })?;
            Ok(json!({"ok": true, "id": job.id, "filename": job.filename, "state": "queued"}))
        }
        _ => bail!("Unknown command"),
    }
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
