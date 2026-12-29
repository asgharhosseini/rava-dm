# 0.3.0 verification

- 20 core tests: 14 existing transfer tests plus 6 intake/metadata/path/state tests. No job before approval; capture requires ready/commit/activate; activation is idempotent; cancellation/expiry/recovery persist correctly; exact folder/queue/limits survive reopen; occupied files/invalid paths/insufficient space fail safely; UTF-8 filenames and HEAD-only/unknown-size metadata.
- 12 extension tests, including browser pause/approval/commit/cancel/activate ordering, decline/expiry resume, cancellation rollback and preserved-link recovery after activation failure.

Follow-up extension 0.3.1 adds a thirteenth passing test for concurrent activation versus abort. Its real Tauri/Chromium/native integration was rerun successfully. Popup wording now describes pending review accurately. The desktop protocol and app version remain 0.3.0.

- Three Native Messaging protocol tests verify durable pending intake without creating a job, strict inputs and origin rejection. The legacy immediate-add message is no longer accepted.
- Eight rendered UI scenarios pass, including remembered folder/new queue, filename conflict, per-download limits, Persian/dark/RTL scheduling validation and keyboard cancellation.
- Real Windows WebView2 test verifies **zero file GETs before confirmation**, then byte-exact HTTP range transfers and live native pending intake. Native screenshots include native-download-review.png.
- Real Tauri + Chromium + dedicated temporary Native Host integration passed: video review/paused queue, Chrome paused while reviewing, exact-byte transfer only after approval, cancellation resume, controlled fixture expiry resume, injected native-failure resume and excluded-host bypass. See preview-integration-result.json. The expiry test changes only its isolated test DB clock field; it does not pretend to wait two minutes.
- Rust clippy workspace/all targets with warnings denied, frontend build and updater verification tests passed locally.

Fixtures contain only local generated text bytes and a locally generated silent WebM. Personal Chrome profiles and the production Native Host registration are not edited by the integration harness. Platform release builds are tracked in GitHub Actions; manual macOS installation/UI testing remains outstanding.

## Installed upgrade verification

The actual Windows installation upgraded from 0.2.0 to the public 0.3.0 build through the official signed GitHub updater. Cancellation, retry, installation, restart and the subsequent no-newer-version check passed. All three existing download IDs/statuses and all pre-existing settings were preserved; additive settings are permitted. See installed-updater-result-0.3.0.json and installed-update-dialog-0.3.0.png. The app was subsequently reopened normally, without debugging arguments.

The installed EXE matches the public portable reference after accounting for Tauri's standard three-byte NSIS bundle marker; both installed sidecars match the public archive byte for byte. All 13 installed Chrome files match the public 0.3.1 ZIP (SHA-256: 21a54d09c70cd4226d169a1f0adf9a6c2c001022409b532a3d29c849d5d989e8). The existing extension was reloaded through Chrome's normal extension UI, retained its stable ID, and displayed version 0.3.1 with the enabled state. Its real connection check then reported “Connected · 0.3.0” and the new review-before-download message. Existing capture/video preferences were not changed.
