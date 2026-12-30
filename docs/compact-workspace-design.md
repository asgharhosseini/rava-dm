# Compact download workspace

The user needs to scan many transfers, clear finished history and stop an entire queue without the scheduler immediately starting its next job. Keep the existing React/Tauri workspace, restrained green accents, existing icon library, light/dark themes and Persian RTL support.

Primary actions: new download, pause/resume all, and pause/resume the selected queue. Secondary actions: retry failures, clear completed history with a counted confirmation, and sort the current list. Global controls apply across search/category filters. Queue controls use the named queue. History cleanup confirms a fixed list of IDs and preserves files on disk.

Rows target roughly 58–64 px at desktop, with smaller icons and reduced vertical padding rather than unreadably small text. Long filenames truncate; details retain their full text. Controls wrap at 820×720 and 390×844; 1365×900 is the main desktop target. All buttons keep visible focus and accessible names.

States: loading keeps existing progress feedback; empty disables cleanup/retry; engine errors retain the last snapshot and disable mutations; partial state leaves failed transfers visible with retry; success refreshes rows and announces completion; browser-only preview keeps desktop controls disabled. Queue holds and global hold are persistent and visible, including after app restart.
