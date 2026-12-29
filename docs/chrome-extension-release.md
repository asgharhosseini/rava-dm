# Rava Connect 0.3.1 — Chrome extension

[Download the Chrome ZIP](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.3.1/Rava-Connect-Chrome-0.3.1.zip) · [راهنمای فارسی نصب](https://github.com/asgharhosseini/rava-dm/blob/main/docs/chrome-extension.fa.md)

- Standalone Chrome package with manifest.json at the archive root.
- Stable extension ID: `pflndnpfhbbcdhpfedfhcflboddfpojp`.
- Requires Rava desktop 0.3.0 or later on Windows/macOS.
- A separate SHA-256 file verifies the ZIP.
- Optional automatic capture with safe pause/ACK/cancel ordering and hostname exclusions.
- Every request opens desktop review; choose the path, queue and transfer options before starting. Cancellation/expiry resumes the browser.
- Approval and browser cancellation precede activation. The 0.3.1 patch honors an activation that wins a concurrent rollback, preventing an automatic duplicate transfer.
- Recovery alarms handle incomplete browser handoffs; locally held request/download IDs are cleared when resolved.
- Direct-video buttons on dynamic players, permitted frames and fullscreen containers.
- Excluded sites and disabled video detection do not populate the response-metadata cache. Partial HTTP responses and adaptive stream fragments are excluded from network video suggestions.
- If Chrome cannot cancel an already accepted transfer, it stays paused with an explicit instruction, preventing automatic duplicate downloading.

Extract to a permanent folder. Open chrome://extensions, enable Developer mode, click Load unpacked and select that folder. Register Chrome in Rava with the stable ID above, then click Check connection in the extension.

For existing installations, replace files in the same permanent folder and click Reload. The ID and saved capture preference remain stable. Reload open web pages to attach video buttons.

This package is not a Chrome Web Store listing; Chrome's standard developer-mode installation is required. New installations keep capture off until enabled. Direct HTTP/HTTPS files are supported; Blob/HLS/DASH/DRM extraction, cookies and POST bodies are not. HTTP/HTTPS site access is needed for video buttons; metadata stays bounded in memory and is cleared on navigation/tab closure.

[GitHub](https://github.com/asgharhosseini) · [Support Rava](https://donofa.ir/asgharhosseiniv)
