# Rava 0.6.0 — compact workspace and queue controls

- Compact download rows with smaller icons and less vertical whitespace; light/dark themes, Persian RTL and narrow layouts.
- Pause/resume all downloads and individual queues. Holds persist across restart and apply to newly added jobs too. Resume-all releases every hold; resume-queue releases that queue only. Future scheduled start times are preserved.
- Clear completed history with a counted confirmation. Only the confirmed completed entries are removed; downloaded files and later completions remain intact.
- Retry failed downloads globally or within a queue, a dedicated failure filter, and sorting by date, filename or size.
- Preferences saves preserve current queue holds even if the form was opened before the hold changed.
- Rava Connect 0.4.4 keeps source URLs unchanged and excludes query-bounded fragments instead of deleting URL parameters. Preview requests retain the supplied browser User-Agent.

## Validation and compatibility

Rust tests cover real local byte-exact downloads, persistent queue holds, isolation between queues, future jobs, scheduling, history cleanup and checkpoint recovery. Browser tests use an explicitly mocked desktop bridge and synthetic data; local silent-media integration separately exercises FFmpeg. They are not live YouTube success tests.

The outstanding YouTube HTTP 403 case is not fixed or claimed fixed by this release. Video capture still requires reusable clear HTTP sources; no signature/token circumvention, DRM, browser-cookie forwarding or SABR/POST-only extraction is provided. FFmpeg remains external for HLS/DASH and audio/video merging.

Chrome setup remains opt-in and guided. Existing developer-mode installations require Reload after their files are updated. No Chrome preferences or force-install policies are changed.

Windows: Rava_0.6.0_x64-setup.exe. macOS: Rava_0.6.0_universal.dmg. Tauri updater signatures are supplied; OS publisher certificates/notarization and manual macOS installation/UI verification remain outstanding.

[Source](https://github.com/asgharhosseini/rava-dm) · [Support](https://donofa.ir/asgharhosseiniv)
