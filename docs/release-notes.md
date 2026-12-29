# Rava 0.3.0 — review before downloading

Every desktop, browser and direct-video request now opens a download review dialog before transferring a file in Rava.

- Preview filename, source/type and known size; HEAD-only metadata with honest unknown-size feedback.
- Edit the filename and exact destination, use the native folder picker and remember the folder for future downloads.
- Select or create a persistent queue; start now, queue without starting or schedule for later.
- Per-download connection/rate limits and optional SHA-256.
- Final path/free-space checks, occupied/reserved name warnings and write-access validation.
- Browser downloads stay paused while you review. Cancel/timeout resumes Chrome. Confirmation, browser cancellation and durable activation are separate steps, with recovery for interrupted handoffs.
- English/Persian, RTL, light/dark/system themes and keyboard access.

## Downloads and upgrade

Windows: Rava_0.3.0_x64-setup.exe or the portable ZIP. macOS: Rava_0.3.0_universal.dmg or universal app ZIP. Chrome: Rava-Connect-Chrome-0.3.0.zip. Update both the app and extension. Existing unpacked Chrome installations keep the same ID and folder: replace files and click Reload in chrome://extensions, then reload web pages. This extension also uses alarms to recover unfinished browser pauses. Older extension requests fail safely with an upgrade instruction.

Recommended Chrome patch: [Rava Connect 0.3.1](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.3.1/Rava-Connect-Chrome-0.3.1.zip), which covers a concurrent activation/rollback response without resuming a duplicate browser transfer.

The signed application updater remains available from earlier 0.2.0 installs. Existing download history/settings are retained. The app feed is independent of extension release ordering.

## Limits

This remains a prerelease. Tauri update signatures are supplied; Windows Authenticode certificates and Apple notarization are separate and are not supplied. macOS is ad-hoc signed. Manual macOS UI/installation testing remains outstanding.

Direct HTTP/HTTPS files are supported; Blob/HLS/DASH processing, DRM, cookies/POST-body forwarding, FTP and Safari's native bridge are not. Metadata can be unavailable; expiring/authenticated URLs may fail when the actual transfer starts. In an ambiguous interrupted browser handoff, review the saved request and browser before recovery.

[Source](https://github.com/asgharhosseini/rava-dm) · [Support Rava](https://donofa.ir/asgharhosseiniv)
