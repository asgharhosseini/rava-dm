# Rava 0.4.0 — video source detection and streaming capture

- Detect video/audio HTTP 206 responses, extensionless media endpoints and HLS/DASH playlists. Blob-based players can use their observed HTTP sources.
- Select video plus a separate audio track; save as one MKV/MP4 through FFmpeg without re-encoding.
- Keep bounded observations in memory-only session storage across worker restarts; expire after 20 minutes and clear on navigation/tab closure.
- Show frame-level sources on pages with multiple players, with a selection warning and Refresh sources button.
- Preserve download review, folder memory, queues and scheduling before any Rava transfer. Streaming files have unknown size; pausing restarts them. Connection/rate limits are unavailable for streaming and explained in review.

## Install / update

Update both Rava and Rava Connect to 0.4.0. Windows: Rava_0.4.0_x64-setup.exe. macOS: Rava_0.4.0_universal.dmg. Chrome: Rava-Connect-Chrome-0.4.0.zip. The existing stable Chrome ID and saved preferences are retained; replace files in the same folder, click Reload in chrome://extensions and reload video pages.

**FFmpeg is an external requirement for HLS/DASH and audio/video merging; it is not bundled.** Install FFmpeg on PATH or beside the app and restart Rava and Chrome. Direct files do not need it. [Official FFmpeg downloads](https://ffmpeg.org/download.html).

Play the video with sound, open its Rava button and refresh sources. Choose the correct video and audio, then review and confirm in Rava. On multiple-player pages, verify the selected source.

## Compatibility limits

This supports observed clear HTTP sources, not every YouTube/LinkedIn player. SABR/UMP POST-only playback, browser-only MediaSource data without a reusable HTTP source, DRM, cookies/login forwarding and expired signed URLs remain unsupported. No signature deciphering or DRM bypass is performed. Encrypted manifests are rejected; FFmpeg crypto/local-file input protocols are disabled. Streaming supports HTTP proxies only; unsupported proxy modes fail explicitly.

This remains a prerelease with Tauri updater signatures. Windows Authenticode and Apple notarization are not supplied. macOS is ad-hoc signed; manual macOS installation/UI testing remains outstanding.

[Source](https://github.com/asgharhosseini/rava-dm) · [Support Rava](https://donofa.ir/asgharhosseiniv)

Recommended extension patch: [Rava Connect 0.4.1](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.4.1/Rava-Connect-Chrome-0.4.1.zip), which reconnects stale video buttons in existing SPA tabs when its panel is opened and restores recent recognized page-resource sources without fetching media. The desktop remains 0.4.0.
