# 0.3.0 verification

- 20 core tests: 14 existing transfer tests plus 6 intake/metadata/path/state tests. No job before approval; capture requires ready/commit/activate; activation is idempotent; cancellation/expiry/recovery persist correctly; exact folder/queue/limits survive reopen; occupied files/invalid paths/insufficient space fail safely; UTF-8 filenames and HEAD-only/unknown-size metadata.
- 12 extension tests, including browser pause/approval/commit/cancel/activate ordering, decline/expiry resume, cancellation rollback and preserved-link recovery after activation failure.
- Three Native Messaging protocol tests verify durable pending intake without creating a job, strict inputs and origin rejection. The legacy immediate-add message is no longer accepted.
- Eight rendered UI scenarios pass, including remembered folder/new queue, filename conflict, per-download limits, Persian/dark/RTL scheduling validation and keyboard cancellation.
- Real Windows WebView2 test verifies **zero file GETs before confirmation**, then byte-exact HTTP range transfers and live native pending intake. Native screenshots include native-download-review.png.
- Real Tauri + Chromium + dedicated temporary Native Host integration passed: video review/paused queue, Chrome paused while reviewing, exact-byte transfer only after approval, cancellation resume, controlled fixture expiry resume, injected native-failure resume and excluded-host bypass. See preview-integration-result.json. The expiry test changes only its isolated test DB clock field; it does not pretend to wait two minutes.
- Rust clippy workspace/all targets with warnings denied, frontend build and updater verification tests passed locally.

Fixtures contain only local generated text bytes and a locally generated silent WebM. Personal Chrome profiles and the production Native Host registration are not edited by the integration harness. Platform release builds are tracked in GitHub Actions; manual macOS installation/UI testing remains outstanding.
