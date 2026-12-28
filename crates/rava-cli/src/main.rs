use anyhow::{bail, Context, Result};
use clap::{Parser, Subcommand};
use rava_core::{data_directory, AddRequest, Manager, Status, Store};
use std::path::PathBuf;

#[derive(Parser)]
#[command(version, about = "Rava — a dependable download manager")]
struct Args {
    #[arg(long, global = true)]
    data_dir: Option<PathBuf>,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Queue a download durably. Open the desktop app or run `rava-cli run` to transfer it.
    Add {
        url: String,
        #[arg(long)]
        directory: Option<PathBuf>,
        #[arg(long)]
        filename: Option<String>,
        #[arg(long)]
        queue: Option<String>,
        #[arg(long)]
        start_at: Option<u64>,
        #[arg(long)]
        sha256: Option<String>,
        #[arg(long)]
        paused: bool,
    },
    /// Transfer a URL and wait until it finishes.
    Download {
        url: String,
        #[arg(long)]
        directory: Option<PathBuf>,
        #[arg(long)]
        sha256: Option<String>,
    },
    /// List downloads as JSON.
    List,
    /// Run the engine until Ctrl+C. The desktop engine must be closed.
    Run,
    Pause {
        id: String,
    },
    Resume {
        id: String,
    },
    Remove {
        id: String,
    },
    Settings,
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    let root = args.data_dir.map(Ok).unwrap_or_else(data_directory)?;
    match args.command {
        Command::Add {
            url,
            directory,
            filename,
            queue,
            start_at,
            sha256,
            paused,
        } => {
            let job = Store::open(&root)?.enqueue(AddRequest {
                url,
                directory,
                filename,
                queue,
                start_at,
                expected_sha256: sha256,
                paused: Some(paused),
                ..Default::default()
            })?;
            println!("{}", serde_json::to_string_pretty(&job)?);
        }
        Command::List => println!(
            "{}",
            serde_json::to_string_pretty(&Store::open(&root)?.list()?)?
        ),
        Command::Settings => println!(
            "{}",
            serde_json::to_string_pretty(&Store::open(&root)?.settings()?)?
        ),
        command => {
            let manager = Manager::open(&root)?;
            match command {
                Command::Download {
                    url,
                    directory,
                    sha256,
                } => {
                    let job = manager
                        .add(AddRequest {
                            url,
                            directory,
                            expected_sha256: sha256,
                            ..Default::default()
                        })
                        .await?;
                    manager.start();
                    loop {
                        tokio::select! {
                            result = tokio::signal::ctrl_c() => { result?; manager.shutdown().await; bail!("Download paused"); }
                            _ = tokio::time::sleep(std::time::Duration::from_millis(200)) => {}
                        }
                        let job = manager.get(&job.id).await?;
                        match job.status {
                            Status::Completed => {
                                println!("{}", serde_json::to_string_pretty(&job)?);
                                break;
                            }
                            Status::Failed => {
                                manager.shutdown().await;
                                bail!("{}", job.error.context("Download failed")?);
                            }
                            _ => {}
                        }
                    }
                    manager.shutdown().await;
                }
                Command::Run => {
                    manager.start();
                    tokio::signal::ctrl_c().await?;
                    manager.shutdown().await;
                }
                Command::Pause { id } => manager.pause(&id).await?,
                Command::Resume { id } => manager.resume(&id).await?,
                Command::Remove { id } => manager.remove(&id).await?,
                _ => unreachable!("Read-only commands were handled above"),
            }
        }
    }
    Ok(())
}
