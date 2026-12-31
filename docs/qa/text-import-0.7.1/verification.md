# Rava 0.7.1 verification

This build includes all [dialog/queue changes verified for 0.7.0](../dialogs-queues-0.7.0/verification.md), plus text-list import. The 0.7.0 installer pipeline was cancelled before publication when text import was requested; the complete release is 0.7.1.

23 mocked-bridge Playwright tests passed, including four new text/TXT import cases. Those four were repeated after refining UTF-8 byte limits, file-read busy state and the form hint. Seven frontend unit tests (four parser cases and three utility cases), 27 extension tests and the production TypeScript/Vite build passed.

Parser checks cover newline, whitespace, Persian/English comma and semicolon, literal custom delimiters, prose URL extraction, BOM/CRLF, exact opaque queries, duplicate removal, invalid protocols/credentials, 1 MiB and 100-unique-link bounds. UI checks cover explicit invalid skipping, zero intake before review, oversized-file recovery and Persian 820/390 layouts. Extraction keeps punctuation and does not parse Markdown/HTML; inspect the exact preview for punctuation adjacent to links.

The unchanged Rust core and desktop checks passed on Windows and macOS in [base-source CI](https://github.com/asgharhosseini/rava-dm/actions/runs/52963702241). The final version is checked again by its release workflow. Publication, native artifact smoke testing and installed-Windows verification are recorded after completion. macOS manual installation/UI and the native application chooser remain unverified.
