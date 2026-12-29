# Extension 0.4.3 quality selection

25 policy/metadata/protocol tests and three utility tests passed. New coverage checks reported resolution/FPS/size, combined audio, unavailable transports, and player-only playback levels without fabricated URLs.

Real isolated Chromium with all web requests locally fulfilled/blocked checks visible selectable quality variants, FPS/size display, unavailable-quality handoff disabled, recovery to a source-backed choice, automatic matching audio, resolution-bearing filenames and the exact selected URLs in a mocked Native Messaging review request. See site-browser-result-0.4.3.json and site-quality-picker-0.4.3.png. Native is explicitly mocked in that test; this is not a live YouTube download-success claim. The generic Blob/worker-restart/legacy-overlay test also passed (media-browser-result-0.4.3.json).

An existing live Chrome player was inspected without fetching media: the expanded selector displayed reported 144p/240p/360p/480p/720p/1080p variants and marked unavailable sources. No live-page images, source URLs, titles, IDs or browsing data are published in this record.

The YouTube HTTP 403 transport issue is separate and remains unresolved. This patch changes quality discovery/selection, not signatures, authentication, SABR/DRM handling or cookie forwarding.
