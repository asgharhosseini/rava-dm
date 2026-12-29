# Rava 0.2.0 — connected downloads and signed updates

An independent download manager with a Rust/Tokio engine, durable SQLite state, a Tauri desktop interface, English/Persian UI and Chromium/Firefox extensions.

New: theme-aware scrollbars, optional automatic browser capture with exclusions, direct-video download buttons, and signed application updates. Capture pauses the browser first and cancels only after durable acceptance; failures resume the browser transfer. Updates show versions, notes and progress, allow cancellation before installation, save download checkpoints and restart Rava. The app feed is independent of extension releases.

## Downloads

- **Windows:** use the `*-setup.exe` installer, or extract the `windows-x64-portable.zip` and run `Rava.exe`.
- **macOS:** open `Rava_0.2.0_universal.dmg` and drag Rava to Applications. `Rava-0.2.0-macos-universal.app.zip` is an alternative archive. Both contain Intel and Apple Silicon binaries.
- **Browser extension:** extract `Rava-Connect-Chrome-0.2.0.zip` and follow `SETUP.md`. Existing users can replace files in the same permanent extension folder and click Reload. No Node.js or Rust installation is needed for release users. The Chrome ID remains `pflndnpfhbbcdhpfedfhcflboddfpojp`.
- **Latest Chrome patch:** [Rava Connect 0.2.1](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.2.1/Rava-Connect-Chrome-0.2.1.zip) improves partial-stream filtering and site exclusions. Extension releases do not change the app update feed.
- `SHA256SUMS-*.txt` contains checksums for the attached files.

This is a **prerelease**. Update artifacts have Tauri signatures. Windows OS publisher certificates and Apple notarization are separate and are not supplied; macOS builds are ad-hoc signed. Operating systems may show publisher/security prompts. No store approvals are claimed. Automated compilation and core tests on macOS do not constitute a manual macOS installation/UI test.

## Included

HTTP/HTTPS, parallel validated byte ranges, pause/resume, safe file publication, SHA-256 checks, retry, persistent queues, one-time scheduling, categories, proxies, per-download rate limits, batch intake, a CLI and authenticated native-messaging intake.

## Current limits

No FTP, Blob playback extraction, HLS/DASH processing, DRM support, full-site mirroring, enterprise authentication, Safari native bridge or unattended system shutdown. Browser capture does not transfer cookies or POST bodies; authenticated downloads may need a direct accessible link. Keep the desktop app open for browser-queued transfers. macOS browser installation is manual.

Video buttons require HTTP/HTTPS site access. Chrome may ask you to accept the added permissions. Cookies, response bodies and browsing history are not collected. Automatic capture stays off until enabled in the popup. Unsupported video streams are reported explicitly.

Created by [Asghar Hosseini](https://github.com/asgharhosseini). [Support Rava](https://donofa.ir/asgharhosseiniv).
