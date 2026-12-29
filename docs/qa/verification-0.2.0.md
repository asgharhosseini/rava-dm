# 0.2.0 verification

- Rust: 14 core transfer tests, including update suspension/checkpoint/recovery, passed locally on Windows.
- Official updater: signature, corruption, signed-version mismatch, old versions, wrong platform, malformed feed, HTTP 429 and offline endpoint tests passed.
- Rust clippy workspace/all targets with warnings denied passed.
- Frontend build, 3 utility tests and 6 extension protocol/identity/capture-policy tests passed.
- Six rendered UI scenarios passed. The added scenario exercises update dialog versions/notes/Later and thin, themed, stable scrollbars in light LTR, dark RTL and system-dark RTL. UI screenshots use explicitly mocked download/update state.
- Real Windows release binary: WebView2 IPC, local byte-exact range transfers, external native intake, SHA-256, persisted Persian/dark settings passed (`native-windows-result.json`).
- Browser-native testing uses an isolated Chromium profile, a locally generated silent WebM and local text-file responses. Real native ping, video intake and capture ACK are distinguished from an intentionally injected native-failure test. See `extension-browser-result.json` for the checks completed.

No manual macOS installation/UI test is claimed. Release build results are recorded in GitHub Actions. Direct-video detection is not universal; adaptive/Blob/protected media remains unsupported. OS publisher certificates/notarization are separate from Tauri update signing.

Follow-up Rava Connect 0.2.1 adds two passing tests (8 extension tests total): network suggestions reject partial/adaptive fragments, and browser cancellation failure after native ACK never resumes a duplicate transfer. Its real isolated browser scenarios were rerun with installed Native Host 0.2.0. Chrome on this machine was reloaded to 0.2.0, showed Connected · 0.2.0, and automatic capture plus video buttons were enabled through its normal UI.
