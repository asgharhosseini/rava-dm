# Review before downloading

Rava 0.3.0 shows **Review download** before a new desktop, extension or direct-video request can transfer bytes. Desktop URL entry prepares requests; it does not enqueue jobs. Each bulk URL is reviewed separately. The review includes the server filename, type/domain, size when known, editable filename, native folder picker, exact-folder memory, existing/new queue names, start/paused-queue/schedule modes, per-download connections/rate limit and optional SHA-256.

Metadata uses HEAD with a timeout. Unsupported HEAD/offline endpoints show unknown size and a retry; no GET body is fetched for preview. The final path, existing/reserved filename, write access and available space are checked before confirmation. File publication remains atomic and never overwrites existing user files. Disk availability is a point-in-time check, not a reservation.

Remembering a folder overrides automatic category subfolders for later requests. Changing the base download directory in Settings clears that override. Queue names and the last selected queue persist. A paused queue selection creates a paused job; resume it when desired. Limits are saved on each download and override global defaults only for that job.

## Browser handoff

The 0.3.0 Native Messaging capability `download-preview-v1` is required. Older extension `add` messages are rejected with an upgrade instruction so they cannot silently cancel a browser file before confirmation. Upgrade both desktop and extension.

An automatic browser download is paused, then a durable intake request is stored for up to 120 seconds. Approval changes it to `ready`, without creating a job. The extension commits the handoff, cancels Chrome and activates the saved request; only activation creates a job in the same SQLite transaction as the final intake state. Cancel, expired review or pre-cancellation host failure resumes the browser. Repeated activation is idempotent; an abort racing activation never reports a successful rollback after a job exists.

If the worker disappears after Chrome cancels but before activation, an alarm can finish the saved handoff. Held request/download IDs are retained locally until resolved. If browser completion cannot be determined, the app offers an explicit recovery review after the lease expires; the user checks the browser before starting the saved link. This avoids silently losing a link or automatically starting a duplicate. Pending requests/preferences survive restarts.

## Verification

Core tests exercise no job before confirmation, exactly-once activation, cancellation/expiry, recovery, persisted folder/queue/limits, disk/path/name validation and HEAD-only metadata with UTF-8 filenames. UI fixtures cover both languages/themes and keyboard cancellation. `tests/native-desktop.mjs` verifies no file GET before confirmation in real WebView2. `npm run test:extension` runs real Tauri/Chromium/native messaging against local silent video/text fixtures, including paused browser state, desktop cancellation, controlled fixture expiry, native-failure injection and byte-exact publication. Its test registration uses a dedicated temporary native host name, not the user's production registration.
