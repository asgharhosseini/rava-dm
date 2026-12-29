# Rava Connect 0.4.2 — player metadata detection

[Download Chrome ZIP](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.4.2/Rava-Connect-Chrome-0.4.2.zip)

- Read existing clear player URLs from YouTube metadata, not just DOM/performance/network observations.
- Prefer an exact browser-observed URL for the same resource/format; no signed-field transformation.
- Parse LinkedIn comment-wrapped JSON, JSON-LD contentUrl and nested streaming locations.
- Identify opaque LinkedIn CDN endpoints by HEAD so extensionless MP4 links are not discarded or mistaken for DASH.
- Avoid merging a second audio track into an already-combined format.
- Report unsupported SABR/signature-wrapped/protected-only player states explicitly.

Requires Rava desktop 0.4.0 or later. Stable extension ID and preferences are retained. Replace files in the same folder and Reload in chrome://extensions; the panel reattaches open video tabs. This remains a developer-mode package, not a Web Store listing.

**Known limit:** a YouTube URL can be found yet return HTTP 403 when transferred. That rejection is not claimed as fixed. No universal YouTube/LinkedIn support, signature deciphering, attestation-token generation, cookies or DRM bypass is supplied. [Verification scope](https://github.com/asgharhosseini/rava-dm/blob/main/docs/qa/verification-0.4.2.md).
