# 0.5.0 setup verification

Nine rendered UI tests passed, including first-launch consent, Later, Never, no prepare command before consent, manual reopening, explicit consent=true and the final Chrome Load unpacked instructions. The focused setup test passed again after adding Never coverage. The approved preparation in this UI harness is mocked, not a real Chrome installation. chrome-setup-guide.png was visually inspected.

Frontend build, workspace clippy/all targets with warnings denied, formatting, 18 extension tests and three utility tests passed. App bundles include the Chromium extension through an explicit Tauri resource mapping, generated before packaging. The consent status/dismissal code only reads/writes app-owned setup state; prepare requires consent=true before copying or invoking native registration.

Chrome official external installation policy requires Web Store publication on Windows/macOS. The current developer bundle therefore provides consent plus preparation and guided completion, not a claim of automatic or successful Chrome installation. No protected Chrome preferences, enterprise force-install policy or browser security settings are changed. See docs/chrome-installation.md. Manual macOS UI/installation testing remains outstanding.
