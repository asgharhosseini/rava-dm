# Architecture

```text
Tauri interface ─┐
                ├─ Manager / scheduler ─ transfer workers ─ HTTP(S)
CLI engine ─────┘          │                     │
                          └─ SQLite + durable part files
Browser extension ─ Native Messaging ─ rava-native ─ SQLite intake
```

`rava-core` owns validation, persistence, the exclusive engine lease, scheduling, transfer workers, file identity, rate limiting, integrity and publication. `rava-cli` can enqueue while the desktop is open, or own the engine when the desktop is closed. `rava-native` only performs bounded, allowlisted durable intake; it does not expose a TCP server. Tauri exposes a narrow typed command surface to bundled assets.

SQLite uses WAL, FULL synchronization and schema version 1. Download records contain versionable JSON payloads; opening a newer schema fails rather than downgrading it. Only one transfer engine owns a data directory. Other processes may add new jobs; the engine imports them every 300 ms. Queues use FIFO ordering under a shared global concurrency limit. Additive settings persist global and named-queue holds. The scheduler reads these under its state lock, preventing newly queued work from escaping a hold. Pausing checkpoints active transfers; resume-all releases all holds, while resume-queue releases that queue only. Bulk resume preserves scheduled timestamps. Preferences saves preserve the current holds even when submitted from a stale form.

Completed-history cleanup takes the IDs confirmed by the user, checks they are still complete, and deletes those history rows transactionally. It never removes downloaded files or automatically includes a download that completed after confirmation opened.

Transfers probe the server with `Range: bytes=0-0`, validate Content-Range, request identity encoding and distribute at most 128 work units over bounded connections. A server ignoring Range gets a single stream. Part files are flushed/synced before checkpointing offsets; uncheckpointed bytes are trimmed on restart. Resume requires equal size and a matching strong ETag, or matching Last-Modified when neither side has a strong ETag. Without a reliable validator, transfer restarts conservatively.

Completed parts are merged in a worker thread into a temporary file in the destination directory. The merge computes SHA-256, checks the expected hash if provided, syncs the output and stores the publication intent in SQLite. `persist_noclobber` publishes without overwriting an existing file. Startup can reconcile a crash after publication but before the final database state update by hashing the published file. Parts are then removed. A hard power loss still depends on filesystem/hardware durability; no absolute power-loss guarantee is claimed.

Memory is bounded by network chunks, a 256 KiB merge buffer per job and metadata; entire downloads are not buffered. GUI polling is every 750 ms. Settings apply to the next start/resume. Background close-to-tray is distinct from quitting, which cancels workers and checkpoints remaining progress.

The app and host use `directories::ProjectDirs::from("io", "asgharhosseini", "Rava")`. `RAVA_DATA_DIR` overrides this for isolated tests. The default destination is the user's Downloads/Rava folder, optionally split by category. Download history stores source URLs (including signed query strings) and paths locally; users should treat that database as sensitive. Passwords and cookies are not accepted/stored as credentials in this release.
