# Chrome extension setup after app installation

Rava 0.5.0 asks on first launch whether to set up Chrome integration. Later snoozes the question for 24 hours; Don't ask again persists across restarts. Browser extension settings can always reopen setup.

Before consent, the app only reads setup status. After explicit consent it copies the bundled extension into a stable per-user folder, registers the bundled Native Messaging host for the stable extension ID and offers to open Chrome and the extension folder. Downloads and existing browser preferences remain untouched. Preparation is never reported as a successful Chrome installation.

The current package is an unpacked developer extension. The user must finish with Developer mode / Load unpacked in Chrome, or Reload if it was already loaded. Chrome controls that final step. We do not change Chrome Preferences, Secure Preferences, enterprise force-install policies or OS browser defaults.

Fully automatic external installation on Windows/macOS requires a published Chrome Web Store item and Chrome's own enablement confirmation. There is no published Rava Web Store listing yet, so the app must use the guided developer flow. See [Chrome's supported external installation methods](https://developer.chrome.com/docs/extensions/how-to/distribute/install-extensions).
