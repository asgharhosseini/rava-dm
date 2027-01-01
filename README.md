<p align="center"><img src="public/rava.svg" width="80" alt="Rava logo"></p>
<h1 align="center">Rava Download Manager</h1>
<p align="center">A calm, capable download manager. Rust at the core. Windows and macOS at home.</p>
<p align="center"><a href="https://github.com/asgharhosseini/rava-dm/releases">Downloads</a> · <a href="README.fa.md">فارسی</a> · <a href="https://donofa.ir/asgharhosseiniv">Support Rava</a> · <a href="https://github.com/asgharhosseini">Asghar Hosseini</a></p>

Rava is an independent, MIT-licensed desktop download manager built with Rust, Tokio, SQLite and Tauri 2. The interface supports English, Persian, RTL, and light/dark themes. This is an early development release, with implemented features and gaps documented explicitly.

**Chrome extension:** [download Rava Connect 0.5.0](https://github.com/asgharhosseini/rava-dm/releases/download/v0.8.1/Rava-Connect-Chrome-0.5.0.zip), then follow the [setup guide](docs/browser-extension.md) or [راهنمای فارسی](docs/chrome-extension.fa.md).

![Rava running on Windows with two completed, verified local test downloads](docs/qa/smart-downloads-0.8.0/native-windows.png)

## Working features

Version 0.8.1 reorganizes main preferences into compact Download, Queues, Browser, After completion and Appearance tabs. Drafts survive tab changes, queue/browser actions stay independent and Save reveals invalid fields in their own tab. [Guide](docs/settings-tabs.md).

Version 0.8.0 adds smart filenames, compact independent transfer windows with tabs, queue concurrency/order/start-stop plans, and optional Quit/Sleep/Shutdown actions with a cancellable countdown. [Guide and Persian instructions](docs/smart-downloads.md) · [Verification](docs/qa/smart-downloads-0.8.0/verification.md).

Version 0.7.1 adds text/TXT link-list import with explicit separators, exact previews, duplicate counts and opt-in invalid-entry skipping. [Guide](docs/download-dialogs-queues.md#import-a-download-list-from-text).

- HTTP/HTTPS transfers, parallel range work units, connection reuse and single-stream fallback.
- Pause/resume with durable checkpoints, conservative file-identity validation, retry and restart recovery.
- Atomic publication without overwriting existing files, SHA-256 verification and bounded concurrency.
- Persistent queues, one-time scheduling, categories, per-download speed limits and HTTP/SOCKS proxies.
- Batch URL intake, text-file import, search, details, source-link replacement and folder reveal.
- Native desktop tray/menu, CLI and browser native-messaging intake.
- Optional browser capture with exclusions, direct-video download buttons, themed scrollbars and [signed application updates](docs/updates.md).
- [Review before downloading](docs/download-review.md): filename/size, exact remembered folder, queue creation, start/paused-queue/schedule modes, per-file limits and checksum. Browser cancellation/timeout resumes Chrome.
- [Completion/progress dialogs and queue management](docs/download-dialogs-queues.md): explicit file actions, persistent notification preference, per-job controls, named queue editing/reassignment and bulk moves. Expanded settings include remembered/default queues and confirmed reset.

## Development

Install Node.js 22+ (24 recommended), Rust stable and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). Windows needs MSVC and the Windows SDK; macOS needs Xcode Command Line Tools.

```sh
npm ci
npm run build
npm run cargo -- test -p rava-core --locked
npm test
npm run desktop
```

`npm run desktop:build` creates platform installers and needs `TAURI_SIGNING_PRIVATE_KEY` for update signatures; see [maintainer instructions](docs/updates.md). `npm run dev` opens a **browser preview only**; downloads require the desktop application. Rust tools provisioned locally in `.tools/` are detected without changing the system PATH.

## Release status

Windows release compilation, real native UI transfers, native-host intake and SHA-256 integrity were verified locally. macOS uses the shared Rust/Tauri source and a universal build workflow; consult [GitHub Actions](https://github.com/asgharhosseini/rava-dm/actions) for completed platform results. Manual macOS installation/UI testing remains outstanding. Download links are available once a release is published.

See the [feature matrix](docs/feature-matrix.md), [browser setup](docs/browser-extension.md), [architecture](docs/architecture.md), [CLI reference](docs/cli.md) and [verification record](docs/qa/README.md). This release does not claim full IDM feature parity. FTP, full-site mirroring, DRM, enterprise authentication and Safari's native bridge remain outside the current implementation.

## Support

Created by [Asghar Hosseini](https://github.com/asgharhosseini). Donations: [donofa.ir/asgharhosseiniv](https://donofa.ir/asgharhosseiniv). There are no embedded payment credentials or tracking services.

## License

[MIT](LICENSE). Third-party libraries retain their own licenses. Rava is not affiliated with Internet Download Manager or Tonec.

Version 0.4.0 adds observed HTTP 206 / Blob-player sources, clear HLS/DASH and audio/video merging through separately installed FFmpeg. Streaming restarts after pause and has no rate/connection limits. Universal YouTube/LinkedIn support is not promised; see [compatibility](docs/browser-extension.md).

0.4.1 repairs stale content scripts in open SPA tabs: opening the extension panel reattaches video buttons without navigating or fetching media, and recent recognized resource timings can restore sources lost during an update. A full Ctrl+Shift+R reload also removes an invalidated old script.

Version 0.5.0 adds first-launch opt-in Chrome setup with bundled extension files and native-host registration after consent. Final developer-mode installation remains in Chrome until Web Store publication. [Setup flow](docs/chrome-installation.md).
