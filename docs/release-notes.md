# Rava 0.5.0 — opt-in Chrome setup

- First launch asks whether to prepare Rava Connect for Chrome.
- Yes prepares bundled files and the native bridge, then opens the browser installation guide. No Chrome integration files or registration are changed before consent.
- Later snoozes for 24 hours. Don't ask again persists. Setup can be reopened from Browser extension settings.
- The extension ships inside Windows/macOS app bundles, so its files are available offline.
- Existing history/settings remain intact. Rava Connect stays at 0.4.1.

## Chrome requirement

This is guided setup for the current developer-mode package, not a silent or completed Chrome installation. Chrome Web Store publication is required for automatic external installation on Windows/macOS; that listing does not exist yet. The user finishes Load unpacked (or Reload for an existing installation) in Chrome. No protected Chrome preferences or force-install policies are modified.

[Setup details](https://github.com/asgharhosseini/rava-dm/blob/main/docs/chrome-installation.md) · [Chrome policy](https://developer.chrome.com/docs/extensions/how-to/distribute/install-extensions)

Windows: Rava_0.5.0_x64-setup.exe. macOS: Rava_0.5.0_universal.dmg. Tauri update signatures are supplied; OS publisher certificates/notarization and manual macOS installation/UI verification remain outstanding.

Video capture compatibility remains unchanged: observed clear HTTP sources, external FFmpeg for HLS/DASH/merging; no universal YouTube/LinkedIn, SABR/POST-only, DRM or cookie forwarding support.

[Source](https://github.com/asgharhosseini/rava-dm) · [Support](https://donofa.ir/asgharhosseiniv)
