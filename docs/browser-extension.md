**0.4.0 video capture:** observed HTTP 206 video/audio, HLS and DASH playlists are now detected, including players whose DOM source is Blob. Separate tracks can be combined with FFmpeg. Install FFmpeg on PATH (or beside Rava) and restart Rava/Chrome; it is an external dependency, not bundled. Play the video with sound, open its Rava button, refresh sources and select video/audio. On pages with several players, verify the selected source.

# Rava Connect setup

**0.3.0:** update both desktop and extension. Requests open the new [download review dialog](download-review.md). Native messaging stores a pending request, not a runnable download; Chrome remains paused during the 120-second review. The handoff commits/cancels/activates only after approval. Cancel, expired review or a pre-cancellation native failure resumes Chrome. Recovery alarms retain only held download/request IDs until the transaction resolves. Old extension messages are rejected safely with an upgrade instruction.

Download the browser extension ZIP from [Rava releases](https://github.com/asgharhosseini/rava-dm/releases). Install Rava itself first. Node.js and Rust are only needed by developers, not by release users.

**Chrome-only package:** [Rava Connect Chrome 0.4.1](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.4.1/Rava-Connect-Chrome-0.4.1.zip). Its `manifest.json` is at the ZIP root; select that extracted directory directly. [راهنمای فارسی نصب کروم](chrome-extension.fa.md).

The Chrome package has the stable ID `pflndnpfhbbcdhpfedfhcflboddfpojp`, maintained by a public manifest key. The key is not a private signing credential. The older combined 0.1.0 package used a path-derived ID; do not assume it has the same ID.

## Chrome, Edge, Brave and Opera

1. Extract the ZIP to a permanent folder. Open your browser's extensions page (`chrome://extensions`, `edge://extensions`, `brave://extensions`, or `opera://extensions`).
2. Enable developer mode, choose **Load unpacked**, and select the extracted `chromium` directory.
3. Copy the extension's 32-letter ID from that page.
4. Open **Browser extension** in Rava and register the browser and extension ID. Alternatively, run the native host registration command below.
5. In the extension popup, click **Check connection**. Keep Rava open to process queued downloads.

Registration only uses the current user's browser settings. It does not install a browser extension automatically or change your normal browser profile preferences. Moving the unpacked extension folder can change its ID; register it again if needed.

## Firefox

1. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `firefox/manifest.json` from the ZIP.
2. Register Firefox in Rava or use the command below. Firefox's extension ID is `rava@asgharhosseini.github.io`.
3. Check the connection in the popup. This unsigned temporary extension is removed when Firefox restarts. Permanent Firefox distribution requires Mozilla signing and is not included in this alpha.

## Command-line registration

On Windows, run from the Rava installation or portable directory:

```powershell
.\rava-native.exe --register --browser chrome --extension-id YOUR_EXTENSION_ID
.\rava-native.exe --register --browser edge --extension-id YOUR_EXTENSION_ID
.\rava-native.exe --register --browser firefox
```

On macOS, with Rava installed in Applications:

```sh
/Applications/Rava.app/Contents/MacOS/rava-native --register --browser chrome --extension-id YOUR_EXTENSION_ID
/Applications/Rava.app/Contents/MacOS/rava-native --register --browser firefox
```

Browser options: `chrome`, `edge`, `brave`, `chromium`, `opera`, `firefox`. Nonstandard browsers may use different manifest locations; Chrome and Firefox are the primary integration targets. Safari's native bridge is not implemented.

## How it works

Native Messaging passes length-framed JSON over stdin/stdout to `rava-native`. Browser allowlists and a second app-side origin allowlist restrict the callers. The host validates URLs and message fields and stores a pending review request in SQLite; no transfer starts until the user confirms. The desktop scheduler imports new entries every 300 ms.

Automatic capture is off by default. When enabled, Rava pauses a new browser transfer, confirms it is still incomplete, waits for durable native acceptance, then cancels it. A native failure resumes the browser transfer; a fast already-completed file is left alone. Private-mode downloads and non-HTTP(S) URLs are not intercepted. Excluded hostnames also exclude their subdomains. A closed desktop app means queued transfers wait until you open it. Session cookies and POST requests are not forwarded.

Page discovery requires a user gesture and uses `activeTab`; up to 100 links can be selected. Video buttons use HTTP/HTTPS content scripts in permitted frames. Read-only response headers identify complete-file endpoints and HLS/DASH manifests, including HTTP 206. No cookies, response bodies or general browsing history are collected by the extension. Up to 256 observed source URLs are held temporarily in memory-only session storage so a worker restart does not lose them; they expire after 20 minutes and clear on navigation/tab closure. Direct sources and optional audio are selectable. Disable video buttons or exclude sites in the popup, then reload affected pages.

FFmpeg stream-copies unprotected observed sources into MKV (or MP4 if renamed), without re-encoding. Manifest inspection occurs only after confirmation; encrypted HLS/DASH is rejected and the FFmpeg crypto/local-file input protocols are disabled. Media captures restart after pausing, have unknown size until completion and do not support connection/KiB-rate limits (the review dialog explains this). HTTP proxies are supported; media captures reject unsupported proxy modes.

YouTube and LinkedIn support depends on what that player actually requests: observed clear HTTP tracks/playlists can be saved. SABR/UMP POST-only playback, browser-generated MediaSource data without a reusable HTTP source, DRM, cookies/login forwarding and expired signed URLs are not supported. No site signature deciphering or DRM bypass is performed. Replay and resend expiring URLs; do not assume all YouTube/LinkedIn videos are supported.

For an existing unpacked installation, replace files in the same permanent folder and click **Reload** in `chrome://extensions`. Chrome may require approval for the added HTTP/HTTPS and webRequest permissions. This is a developer-mode distribution, not a Chrome Web Store release. The public manifest key keeps the extension ID stable across folders and updates.

## Development

```sh
npm run extension:build
npm run cargo -- build -p rava-native -p rava-cli
```

Load `extensions/dist/chromium` or `extensions/dist/firefox/manifest.json`. Register `target/debug/rava-native` (`.exe` on Windows). `RAVA_DATA_DIR` is available for isolated automated tests; normal browser and desktop processes must share the same app data directory.

## Remove integration

Remove the extension in your browser. The native host cannot be contacted by that extension after removal. Manifests use the name `io.github.asgharhosseini.rava`; Windows registrations are under the current user's `Software/<browser vendor>/NativeMessagingHosts` registry path. macOS manifests are in the browser's `NativeMessagingHosts` directory under `~/Library/Application Support`. Retained download history is intentionally not deleted by uninstalling the desktop app.

0.4.1 repairs stale content scripts in open SPA tabs: opening the extension panel reattaches video buttons without navigating or fetching media, and recent recognized resource timings can restore sources lost during an update. A full Ctrl+Shift+R reload also removes an invalidated old script.
