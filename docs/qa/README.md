# Verification evidence

Latest: [Rava 0.8.1 compact main settings tabs](settings-tabs-0.8.1/verification.md). Also see [0.8.0 smart downloads, native windows, queues and completion actions](smart-downloads-0.8.0/verification.md). Historical records below retain their original scope.

`native-windows.png`, `native-windows-persian.png` and `native-windows-result.json` come from the **real release-mode Tauri/WebView2 app**. `tests/native-desktop.mjs` starts that binary with isolated app data, serves deterministic local bytes, adds a transfer through the UI, adds another through the real native host, waits for completion and checks disk bytes and SHA-256. It also persists Persian/dark settings through real IPC. No invoke functions or progress values are mocked in this harness. This is a native app smoke test, not a full installer/uninstaller test.

The harness was also run successfully against the **downloaded public Windows portable artifact**, after checking its ZIP digest against GitHub's published metadata. `RAVA_BIN_DIR` selects that extracted binary directory. Separately, Rava's release-mode CLI downloaded its own 9,541,219-byte public release ZIP over HTTPS using validated byte ranges and the expected published SHA-256; see `https-release-result.json`.

Screenshots containing `fixture` come from Playwright interface tests using an explicitly mocked native bridge. They verify UI behavior: loading, filtering, batch failures, recovery, preferences, confirmation, focus restoration, focus trapping, narrow layouts and selected light/dark text contrast ratios. They are **not** benchmarks or evidence of live internet downloads. `preview-*` screens show the real browser-only mode, which cannot start a download.

Locally completed checks:

- 13 Rust core integration/input tests, including restart checkpoints, ETag change, empty/unknown-size files, retry, invalid ranges, hash mismatch, no-clobber publication and publication-intent recovery.
- 3 native-host framing/intake/validation tests.
- 3 frontend input/progress tests and 2 extension URL/protocol tests.
- 5 rendered interface tests at 1365x900, 820x720 and 390x844.
- `cargo check --workspace`, release build and `clippy --workspace --all-targets -- -D warnings`.
- Real native Windows smoke test described above.
- npm production advisory check: no reported production vulnerabilities at the time of this run. This does not substitute for an independent audit.

The [Windows and universal macOS release build](https://github.com/asgharhosseini/rava-dm/actions/runs/52328919096) completed successfully. macOS core/native tests passed, both Intel and Apple Silicon binaries compiled, and the DMG/app archive were uploaded. A macOS manual installation/UI test, browser-store signing, publisher signing/notarization, sustained real-world performance benchmarks and a >4 GiB transfer test are not claimed.
