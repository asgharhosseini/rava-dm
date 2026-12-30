# Rava Connect 0.4.4

- Whole-file URLs retain every original query byte.
- Query-bounded playback fragments are excluded instead of rewriting their URL into an assumed whole-file URL.
- Partial observations no longer replace independent whole-file player sources.
- Session cache is refreshed so earlier rewritten URLs are not revived after the update.
- Quality selection and the stable Chrome extension identity are preserved.

This is an HTTP correctness update, not a fix for the outstanding YouTube HTTP 403 failure. No universal YouTube download-success claim is made. Sources requiring protected transports remain unavailable.

Included in [Rava 0.6.0](https://github.com/asgharhosseini/rava-dm/releases/tag/v0.6.0). Extract the Chrome ZIP into a permanent folder and use the normal Load unpacked or Reload action in Chrome. Existing preferences and Native Messaging identity are preserved.

[Source](https://github.com/asgharhosseini/rava-dm) · [Support](https://donofa.ir/asgharhosseiniv)
