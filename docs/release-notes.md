# Rava 0.1.0 — alpha

An independent download manager with a Rust/Tokio engine, durable SQLite state, a Tauri desktop interface, English/Persian UI and Chromium/Firefox extensions.

## Downloads

- **Windows:** use the `*-setup.exe` installer, or extract the `windows-x64-portable.zip` and run `Rava.exe`.
- **macOS:** universal `.dmg` and `.app.zip` files are attached only after a macOS build succeeds. If neither appears below, the macOS build is still pending; see GitHub Actions. When available, open the DMG and drag Rava to Applications. Universal builds contain both Intel and Apple Silicon binaries.
- **Browser extension:** extract `Rava-Connect-0.1.0.zip` and follow `SETUP.md`. No Node.js or Rust installation is needed for release users.
- `SHA256SUMS-*.txt` contains checksums for the attached files.

This is a **prerelease**. Windows installers are unsigned; macOS builds are ad-hoc signed, without Apple notarization. Operating systems may show publisher/security prompts. No signing certificates or store approvals are claimed. Automated compilation and core tests on macOS do not constitute a manual macOS installation/UI test.

## Included

HTTP/HTTPS, parallel validated byte ranges, pause/resume, safe file publication, SHA-256 checks, retry, persistent queues, one-time scheduling, categories, proxies, per-download rate limits, batch intake, a CLI and authenticated native-messaging intake.

## Current limits

No FTP, HLS/DASH processing, DRM support, full-site mirroring, enterprise authentication, Safari native bridge, unattended system shutdown or automatic updating. Browser capture does not transfer cookies or POST bodies; authenticated downloads may need a direct accessible link. Keep the desktop app open for browser-queued transfers. macOS browser installation is manual.

Created by [Asghar Hosseini](https://github.com/asgharhosseini). [Support Rava](https://donofa.ir/asgharhosseiniv).
