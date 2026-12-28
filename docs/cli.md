# Command line

Release users can run the bundled `rava-cli` (`rava-cli.exe` on Windows). Developers can prepend `npm run cargo -- run -p rava-cli --` to these arguments.

```sh
rava-cli add https://example.com/file.zip
rava-cli add https://example.com/file.zip --directory /absolute/path --queue Night --start-at 1798500000
rava-cli download https://example.com/file.zip --directory /absolute/path --sha256 EXPECTED_64_HEX_CHARACTERS
rava-cli list
rava-cli settings
rava-cli run
rava-cli pause UUID
rava-cli resume UUID
rava-cli remove UUID
```

`add` durably queues; it does not launch a downloader. Open Rava or use `run` to process the queue. `download` runs until completion, error or Ctrl+C. Ctrl+C checkpoints active work. `list`, `add` and `settings` are safe with the desktop engine running. `run`, `download`, `pause`, `resume` and `remove` require the desktop engine to be closed; a second engine is rejected by a cross-process file lock. Resume changes a job to queued, so follow it with `run` or reopen the desktop app.

`--data-dir /absolute/path` and `RAVA_DATA_DIR` isolate state. Completed and listed records use JSON output. Errors exit nonzero. Removing a record cleans up app-owned incomplete parts and leaves completed user files on disk.
