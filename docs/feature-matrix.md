# Feature matrix — source implementation

This matrix distinguishes source implementation from platform verification. Windows core tests and UI tests run locally. macOS shares the code and has a universal build workflow; consult GitHub Actions for the actual build result. Mock-engine UI tests are not native integration tests.

IDM reference sources: [features](https://www.internetdownloadmanager.com/features2.html), [options](https://www.internetdownloadmanager.com/support/using_idm/options.html), [main window](https://www.internetdownloadmanager.com/support/using_idm/using_idm.html), [about](https://www.internetdownloadmanager.com/support/about.html). Rava's implementation is independent.

| Capability | Rava implementation | Acceptance / limit |
| --- | --- | --- |
| HTTP / HTTPS | Implemented | Byte-exact local server tests; standard TLS verification |
| FTP / MMS | Not implemented | HTTP(S)-only validation is explicit |
| Parallel downloads | Implemented | 1–16 connections per job, 1–16 jobs; range validation and connection pooling |
| Adaptive segment distribution | Partial | Bounded work units go to available workers; running segments are not split dynamically |
| Server ignores Range | Implemented | Single-stream fallback, tested |
| Pause / resume | Implemented | Durable part checkpoints; only matching validators permit byte reuse |
| Restart / crash recovery | Implemented | Active work reopens paused; published files are reconciled using saved SHA-256 intent |
| Retry and recovery | Implemented | Bounded transport / 429 / 5xx retries, numeric Retry-After; no endless retry |
| Refresh expired URL | Implemented | Paused/failed job URL replacement followed by identity validation |
| SHA-256 integrity | Added capability | Hash every completed file; optional expected checksum prevents publication on mismatch |
| Atomic file output | Added capability | No-clobber atomic publication; existing file test |
| Speed / ETA / segment display | Implemented | Derived from engine bytes, not simulated activity |
| Queues | Partial | Named FIFO groups; persistent queue/global holds stop current and future jobs; resume preserves scheduled times. No per-queue budget or priority editor |
| Clear completed history | Implemented | Counted confirmation with fixed IDs; later completions and downloaded files are preserved |
| Retry failed downloads | Implemented | Explicit global/queue retry; scheduling holds remain in effect |
| Scheduling | Partial | Per-item one-time timestamp; due work starts after sleep when the app is running |
| Recurring / sync queues | Not implemented | No daily/weekly recurrence, file synchronization or wake scheduler |
| Shutdown / disconnect / dial-up | Not implemented | No hidden power/network changes; obsolete dial-up behavior intentionally absent |
| Categories | Partial | Extension-based built-ins with optional category folders; no custom rule editor or MIME rules |
| Batch URL intake / import | Implemented | Up to 100 deduplicated URLs, text import, per-URL failure reporting |
| Numbered batch URL templates | Not implemented | Use explicit line-separated URLs |
| Drag-and-drop / clipboard watch | Not implemented | Standard text paste remains available |
| Search, history, file properties | Implemented | Search filename/domain, status/category/queue filtering, source/path/hash details |
| Sorting | Implemented | Newest, oldest, filename and largest first; works with search/category/queue filters |
| Custom columns / skins | Not implemented | Compact responsive table, fixed columns; light/dark/system themes |
| ZIP preview | Not implemented | Archives download normally |
| Site Grabber / full-site mirror | Not implemented | Extension can collect current-page direct links only |
| Direct media links | Partial | Video buttons on direct files, dynamic players and permitted frames; no guaranteed player coverage |
| Clear HLS / DASH and separate audio/video | Implemented with external FFmpeg | Observed HTTP sources only; MKV/MP4 stream copy; no DRM, SABR/POST or cookies; pause restarts; rate limits unavailable; live recording not separately verified |
| Browser handoff | Implemented | Native Messaging ACK follows SQLite commit; protocol tests |
| Browser automatic capture | Implemented, opt-in | Pause/search/ACK/cancel; failure resumes browser; excluded sites and private-download exclusion |
| Browser live integration verification | Windows verified | Real native ping, video intake and capture in isolated Chromium; installed Chrome connection verified. Manual macOS browser testing remains outstanding |
| Chrome / Edge | Packaged | Chromium MV3 package; current-user native registration |
| Firefox | Packaged | MV3 background script, fixed ID; unsigned temporary installation |
| Brave / Opera / Chromium | Compatibility targets | Chromium package and registration paths; no separate manual certification |
| Safari | Not implemented | Needs a Safari app-extension/native adapter and Apple packaging |
| Cookies / POST / authenticated sites | Not implemented | Direct accessible URLs only; explicit referer and user-agent bridge fields supported |
| Basic / Digest / NTLM / Kerberos | Not implemented | Credentials in URLs are rejected; no password manager yet |
| Proxy | Partial | HTTP, HTTPS, SOCKS5 and system-proxy support from reqwest; no PAC editor or credential storage |
| Download quotas | Not implemented | Rate limit is per download, not global or a time-window quota |
| Antivirus integration | Not implemented | Never claims files are safe; no auto-execution |
| Persian / English / RTL | Implemented | UI actions and layout tested in browser; untranslated engine diagnostics remain English |
| Light / dark / system | Implemented | Rendered review at desktop and narrow viewports |
| Tray / Menu Bar | Implemented | Close hides window, tray menu reopens or exits; native Windows smoke test recorded separately |
| CLI | Implemented | Add/list/settings can share live intake; engine/control commands need exclusive ownership |
| Installer / portable archive | Build pipeline | NSIS on Windows; universal DMG/app archive on macOS; inspect release assets for completed outputs |
| Automatic update | Implemented | Official Tauri signatures bound to version, dedicated app feed, progress/cancel, checkpoint pause and restart; see docs/updates.md |
| App plugin API | Not implemented | Crate boundaries support future development; no extension execution surface exposed |
| GitHub and donation links | Implemented | Owner's exact profile and Donofa URL in UI, README and FUNDING.yml |

Platform minimums: Windows 10/11 x64 (WebView2 required) and macOS 11+ at configuration level. Older OS versions, Windows ARM64 and Linux are not release targets. Large-file offsets use u64 and streaming I/O; no real >4 GiB transfer benchmark is claimed.
