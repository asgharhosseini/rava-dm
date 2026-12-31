# Download dialogs and queue management

Keep Rava's compact, restrained workspace and existing tokens, icons, light/dark themes, English and Persian RTL. Primary workflow: inspect a running transfer, control it, then explicitly open its completed file or folder. Show one completion dialog at a time and defer it while another dialog is open. Never launch downloaded files automatically.

Completion notices come from successful, durably published engine transfers, not historical rows discovered on startup. Notices queue until acknowledged during a session. A persistent notification preference can suppress them and be re-enabled in settings. Open With uses a native application chooser and launches only after the user selects a program. Missing files produce a recoverable error.

The transfer dialog shows actual bytes, speed, ETA, connections and segments. Unknown totals use indeterminate progress. Closing it leaves the transfer running. Per-download connection/speed changes checkpoint running jobs before applying and resuming; streaming limitations remain explicit.

Queue creation, rename, deletion/reassignment, and single/bulk moves are transactional. Main queue remains available. Names are trimmed, bounded and unique. Rename preserves queue holds; deletion requires a destination for jobs and pending requests. Moving a running job checkpoints it; a held destination never starts it, and manually paused jobs stay paused. Files and progress are preserved.

Settings are grouped into general/defaults, transfer limits, connection, completion notices, appearance and queues. Reset requires confirmation and preserves operational queue holds and queue definitions. Stale forms cannot undo queue edits.

Verify 1365x900, 820x720 and 390x844, long filenames and paths, keyboard focus/Escape/return, reduced motion, light/dark contrast and applicable loading, empty, error, partial, success and permission states. Browser tests mock the bridge explicitly; Rust local HTTP tests prove actual checkpointing and byte integrity. No live third-party media is required for these tests.

Text import extends the existing New download form. Keep a newline default, offer explicit whitespace/comma/semicolon/literal custom delimiters and URL-token extraction from prose. Never rewrite opaque URL punctuation or query parameters. Display exact previews and valid/duplicate/invalid counts before submitting; skipping invalid entries requires an explicit checkbox. Keep failed intake URLs editable for retry. Bound text files to 1 MiB and each batch to 100 unique valid URLs. Preserve the existing per-file confirmation flow. Verify text import at all three viewports, including Persian RTL, invalid entries, duplicate removal, file size/batch bounds and keyboard disclosure controls.
