# 0.2.0 verification

- Rust: 14 core transfer tests, including update suspension/checkpoint/recovery, passed locally on Windows.
- Official updater: signature, corruption, signed-version mismatch, old versions, wrong platform, malformed feed, HTTP 429 and offline endpoint tests passed.
- Rust clippy workspace/all targets with warnings denied passed.
- Frontend build, 3 utility tests and 6 extension protocol/identity/capture-policy tests passed.
- Six rendered UI scenarios passed. The added scenario exercises update dialog versions/notes/Later and thin, themed, stable scrollbars in light LTR, dark RTL and system-dark RTL. UI screenshots use explicitly mocked download/update state.
- Real Windows release binary: WebView2 IPC, local byte-exact range transfers, external native intake, SHA-256, persisted Persian/dark settings passed (`native-windows-result.json`).
- Browser-native testing uses an isolated Chromium profile, a locally generated silent WebM and local text-file responses. Real native ping, video intake and capture ACK are distinguished from an intentionally injected native-failure test. See `extension-browser-result.json` for the checks completed.

No manual macOS installation/UI test is claimed. Release build results are recorded in GitHub Actions. Direct-video detection is not universal; adaptive/Blob/protected media remains unsupported. OS publisher certificates/notarization are separate from Tauri update signing.

Follow-up Rava Connect 0.2.1 adds two passing tests (8 extension tests total): network suggestions reject partial/adaptive fragments, and browser cancellation failure after native ACK never resumes a duplicate transfer. Its real isolated browser scenarios were rerun with installed Native Host 0.2.0. The installed Chrome extension was reloaded to 0.2.1, showed Connected · 0.2.0, and automatic capture plus video buttons were enabled through its normal UI.

## Installed updater lifecycle

The opt-in Windows harness `tests/updater-installed.mjs` upgraded a local 0.2.0-rc.1 baseline (the same feature code with a prerelease package version) through the real public GitHub feed to the published 0.2.0 installer. It verified detection/notes, cancelling a real download without exiting, retry, signature/version verification by the official updater, NSIS installation, restart, and a subsequent no-newer-release result. Existing download IDs/statuses, settings and the Chrome 0.2.1 manifest were unchanged. The Chrome-only release was already newer in GitHub release ordering, confirming the separate application feed was used.

`installed-updater-result.json` records the successful run; `installed-update-dialog.png` shows the actual Persian dialog. The installed executable matches the public portable build except for Tauri's documented three-byte bundle marker (`UNK` for portable, `NSS` inside NSIS); the harness derives the NSIS comparison reference in memory without modifying any installer, signature or installed file. Installed native-host and CLI binaries also matched their public archive hashes. Rava was then reopened normally without test/debug flags.
