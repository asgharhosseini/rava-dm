<p align="center"><img src="public/rava.svg" width="80" alt="Rava logo"></p>
<h1 align="center">Rava Download Manager</h1>
<p align="center">A calm, capable download manager. Rust at the core. Windows and macOS at home.</p>
<p align="center"><a href="https://github.com/asgharhosseini/rava-dm/releases">Downloads</a> · <a href="README.fa.md">فارسی</a> · <a href="https://donofa.ir/asgharhosseiniv">Support Rava</a> · <a href="https://github.com/asgharhosseini">Asghar Hosseini</a></p>

Rava is an independent, MIT-licensed desktop download manager built with Rust, Tokio, SQLite and Tauri 2. The interface supports English, Persian, RTL, and light/dark themes. This is an early development release, with implemented features and gaps documented explicitly.

## Working features

- HTTP/HTTPS transfers, parallel range work units, connection reuse and single-stream fallback.
- Pause/resume with durable checkpoints, conservative file-identity validation, retry and restart recovery.
- Atomic publication without overwriting existing files, SHA-256 verification and bounded concurrency.
- Persistent queues, one-time scheduling, categories, per-download speed limits and HTTP/SOCKS proxies.
- Batch URL intake, text-file import, search, details, source-link replacement and folder reveal.
- Native desktop tray/menu, CLI and browser native-messaging intake.

## Development

Install Node.js 22+ (24 recommended), Rust stable and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). Windows needs MSVC and the Windows SDK; macOS needs Xcode Command Line Tools.

```sh
npm ci
npm run build
npm run cargo -- test -p rava-core --locked
npm test
npm run desktop
```

`npm run desktop:build` creates platform installers. `npm run dev` opens a **browser preview only**; downloads require the desktop application. Rust tools provisioned locally in `.tools/` are detected without changing the system PATH.

## Release status

Windows compilation and local transfer tests are being validated in this workspace. macOS uses the shared Rust/Tauri source and requires a macOS build and runtime validation. Download links are only available once a release has completed successfully.

See the feature matrix and browser setup documentation added in subsequent development steps. This release does not claim full IDM feature parity. FTP, full-site mirroring, HLS/DASH processing, enterprise authentication, Safari's native bridge and signed automatic updates remain outside the current implementation.

## Support

Created by [Asghar Hosseini](https://github.com/asgharhosseini). Donations: [donofa.ir/asgharhosseiniv](https://donofa.ir/asgharhosseiniv). There are no embedded payment credentials or tracking services.

## License

[MIT](LICENSE). Third-party libraries retain their own licenses. Rava is not affiliated with Internet Download Manager or Tonec.
