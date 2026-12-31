# Rava 0.7.0 verification

19 Playwright UI tests passed using an explicitly mocked desktop bridge, including eight new dialog/queue cases. The affected reset/Persian cases were repeated after simplifying reset and localizing saved feedback. 31 Rust core integration tests and four desktop tests passed; 27 extension tests and three utility tests passed. Clippy completed with warnings denied.

Core coverage includes held-destination active checkpointing, preserved manually paused jobs, per-file limit changes, byte-exact completion after moves, running queue rename, populated deletion/reassignment, pending review redirects, stale preferences, notice session scope and reset preserving holds. Test fixtures contain no external music or private download history.

Open With validates a selected local platform application before invoking the established opener library. Tests do not execute downloaded files. The native OS application picker and manual macOS UI/install remain unverified. Release/platform and installed-Windows results are recorded separately after completion.

The release-mode Windows Tauri/WebView2 harness also passed with isolated app data and no mocked IPC. It downloaded two 8,388,625-byte local fixtures, verified both disk contents and SHA-256, changed active HTTP limits, checkpointed into a held queue, renamed/deleted queues, preserved paused status, resumed successfully, accepted a live native-host intake and persisted completion suppression plus Persian/dark settings. Native screenshots and native-windows-result.json are synthetic test evidence. Four separate Native Messaging tests passed.
