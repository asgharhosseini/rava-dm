# 0.5.0 setup verification

Nine rendered UI tests passed, including first-launch consent, Later, Never, no prepare command before consent, manual reopening, explicit consent=true and the final Chrome Load unpacked instructions. The focused setup test passed again after adding Never coverage. The approved preparation in this UI harness is mocked, not a real Chrome installation. chrome-setup-guide.png was visually inspected.

Frontend build, workspace clippy/all targets with warnings denied, formatting, 18 extension tests and three utility tests passed. App bundles include the Chromium extension through an explicit Tauri resource mapping, generated before packaging. The consent status/dismissal code only reads/writes app-owned setup state; prepare requires consent=true before copying or invoking native registration.

Chrome official external installation policy requires Web Store publication on Windows/macOS. The current developer bundle therefore provides consent plus preparation and guided completion, not a claim of automatic or successful Chrome installation. No protected Chrome preferences, enterprise force-install policy or browser security settings are changed. See docs/chrome-installation.md. Manual macOS UI/installation testing remains outstanding.

Real native Windows verification also passed: first-launch dialog, backend consent=false rejection, durable Later/Never choices and no extension/native-host configuration files on refusal. See native-chrome-setup-result.json. Approved preparation is not claimed as exercised by that native harness.

The local signed NSIS 0.5.0 build was installed over 0.4.0, preserving all five then-existing job IDs/statuses and settings. The pre-existing Chrome extension manifest hash was unchanged before app launch. Bundled chrome-extension/manifest.json version 0.4.1 is present in the installed app directory. The actual Persian consent dialog with Yes/Later/Never was observed in the installed app, and no choice was clicked by automation. The dialog was left for the user.
