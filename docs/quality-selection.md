# Choose video quality

Rava Connect 0.4.3 lists video format metadata supplied by the current player: resolution, FPS, container/codec, known size/bitrate and combined/separate audio. It also includes reported playback levels that have no reusable URL. Formats with different codecs remain distinct.

Open the video button, choose a quality/format and optionally a matching audio track, then Send to Rava. The chosen source and audio are sent in one review request, and the filename includes its resolution when reported. This never changes the website's playback quality or starts a download automatically.

Entries without a reusable URL are labeled explicitly. They can be inspected/selected, but cannot be sent as fake downloads. Source availability is not a successful-transfer guarantee: the outstanding YouTube HTTP 403 case remains unresolved. Only formats reported by that player are listed; we do not invent missing resolutions.

MediaHuman's public product page advertises quality selection up to 4K/8K with audio and playlist/channel support. Its internal implementation is not described there, and Rava does not claim matching YouTube compatibility. [Vendor feature page](https://www.mediahuman.com/youtube-video-downloader/32/).
