# Rava Connect 0.4.1

[Download Chrome ZIP](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.4.1/Rava-Connect-Chrome-0.4.1.zip) · [راهنمای فارسی](https://github.com/asgharhosseini/rava-dm/blob/main/docs/chrome-extension.fa.md)

Detects HTTP 206 video/audio, HLS/DASH manifests and observed sources behind Blob-based players. Choose video and optional audio; Rava 0.4.0 reviews the request before FFmpeg saves or merges it. FFmpeg must be installed separately on PATH or beside Rava. Refresh sources after playing the video with sound. On multiple-player pages, verify the selected source.

The public manifest key preserves Chrome ID pflndnpfhbbcdhpfedfhcflboddfpojp. Existing installations: replace files in the same folder and click Reload in chrome://extensions, then reload web pages. This is a developer-mode ZIP with manifest.json at its root, not a Chrome Web Store release. Capture/video preferences remain unchanged. New installs keep automatic capture off.

Observed URLs remain in bounded memory-only session storage across worker restarts and expire after 20 minutes; navigation/tab closure clears them. No cookies, response bodies or general browsing history are collected. Exclusions and disabled video detection are respected.

Observed clear YouTube/LinkedIn tracks can work; universal site support is not promised. SABR/UMP POST-only playback, DRM, browser-only MediaSource data, cookie forwarding and expired URLs are unsupported. No signatures are deciphered. See [video compatibility and setup](https://github.com/asgharhosseini/rava-dm/blob/main/docs/browser-extension.md).

[GitHub](https://github.com/asgharhosseini) · [Support Rava](https://donofa.ir/asgharhosseiniv)

0.4.1 repairs stale content scripts in open SPA tabs: opening the extension panel reattaches video buttons without navigating or fetching media, and recent recognized resource timings can restore sources lost during an update. A full Ctrl+Shift+R reload also removes an invalidated old script.
