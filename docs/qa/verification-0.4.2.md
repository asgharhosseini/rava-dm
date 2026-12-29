# Extension 0.4.2 source detection

24 extension tests and three utility tests passed. New coverage reads clear YouTube player metadata, excludes signature-wrapped formats without reading/transforming them, reports SABR/protected-only states, rejects stale SPA metadata, prefers an exact already-observed URL for the same resource/itag without transforming signed fields, and parses LinkedIn nested MIME/comment-wrapped JSON.

The site-browser harness runs real Chromium with all web requests locally fulfilled/blocked: MAIN-world player extraction, combined-versus-separate audio selection, SPA invalidation, and LinkedIn opaque contentUrl classification using HEAD (zero media GETs). See site-browser-result-0.4.2.json. The existing Blob/multiple-player/worker-restart/legacy-overlay tests also passed; see media-browser-result-0.4.2.json. These are synthetic pages, not live-site download success claims.

The LinkedIn fix handles VideoObject contentUrl endpoints under dms.licdn.com/playlist/vid that return MP4 even without a file extension. Only HEAD is used to classify this known CDN endpoint; no cookies are sent. Unrecognized or rejected responses are not offered as fake direct files.

Reading a YouTube player URL does not guarantee transfer authorization. A surfaced URL can still return HTTP 403. This release does not claim that rejection is solved or that every YouTube playback is supported. It does not decipher signatures, generate authentication/attestation tokens, forward cookies, request DRM keys or process SABR response bodies. Live signed URLs, personal titles, cookies and browsing data are not included in the repository evidence.
