# Extension 0.4.1 verification

User feedback exposed a stale pre-update content script in an existing YouTube SPA tab. The observed message was Extension context invalidated. Version 0.4.1 reattaches permitted open-tab scripts on install/update and when its toolbar panel opens; per-instance host markers hide legacy overlays. Recognized recent resource timings can restore source URLs without requesting media bodies. Excluded sites, disabled video buttons, credential restrictions, source validation and the desktop confirmation gate remain in place.

18 extension tests and three utility tests passed. Real isolated Chromium passes byte-range/Blob/multiple-player discovery, worker restart, and navigation cleanup. The stale legacy-flag/overlay state is explicitly simulated; opening the popup invokes real script reinjection after an actual worker restart/session-cache reset. This is not claimed as a successful headless runtime.reload test. See media-browser-result-0.4.1.json.

The full real Windows Tauri/Chromium/Native Host test also passed with extension 0.4.1 and app 0.4.0, including review/queue/resume and a merged output with both audio and video tracks. See preview-integration-result-0.4.1.json. Fixtures contain only generated silent media/text. The actual Chrome extension management UI displayed enabled version 0.4.1 and Reloaded after the local installation.

No live YouTube/LinkedIn transfer is claimed. Player-specific SABR/UMP POST-only playback, DRM, cookies/login forwarding and expired sources remain unsupported.
