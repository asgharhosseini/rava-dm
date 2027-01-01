# Smart downloads and completion actions — Rava 0.8.0

## Filenames

The default Smart mode keeps meaningful original names. Generic video names and opaque identifiers use the media title or page title supplied by Rava Connect 0.5.0, keeping the file's real extension. An explicit name edited in the review always wins. Settings also offers Original and Prefer page title modes. Portable Unicode sanitization and duplicate suffixes prevent overwriting existing files; naming does not fetch page bodies.

## Independent transfer windows

Each newly running download can open one native 460×430 window. Progress shows real bytes, speed, ETA and pause/resume. Settings contains per-file transfer limits, completion action, destination queue and an always-on-top toggle. Details contains the source, path, checksum, segments and paused-link replacement. Tabs retain unfinished edits and support keyboard navigation in English and Persian RTL. Long settings scroll inside the window.

Closing this window leaves the engine running. Click the incomplete download's filename to reopen it. Settings controls automatic opening and the default always-on-top state. Main-window close continues to minimize Rava to the tray/menu bar.

## Queues

Manage queues → Queue settings offers concurrency, execution order, a one-time start/optional stop window and completion action. Queue concurrency stays under the application-wide cap. Ordering can be oldest, newest, name or known size (smallest first, unknown sizes last). Plans persist and run while Rava is open, including after a computer resumes from sleep; Rava does not wake a sleeping computer.

Start selected queue overrides that queue's plan. Resume releases its hold while retaining the plan. Pausing one queue disables its automatic plan. Pause all keeps plans but prevents starts. Starting a selected queue during a global hold releases that queue and holds the others. Explicit per-file pauses remain paused. Stop time checkpoints running transfers; a missed time window never starts late. Rename/delete and queue moves preserve profiles and checkpoint files.

## After completion

Settings → After completion defaults to **Do nothing**. Choose Quit Rava, Sleep computer or Shut down computer, and a cancellation countdown from 15 to 3600 seconds (default 60). The review's Advanced section and the transfer window's Settings tab can override one file, including explicitly disabling an inherited action.

Each queue can instead act after **all its files complete successfully**. Paused or failed files prevent queue completion. The queue setting replaces the inherited per-file default; an explicit file override remains explicit. The newest eligible completion event controls the pending action. Active, queued and scheduled downloads, pending reviews and app updates defer execution; the countdown restarts after Rava becomes idle. A held queued/scheduled item still defers it. Manually paused/failed items outside a queue-completion requirement are not active work.

The independent warning shows the action and countdown. **Cancel**, Escape or closing the warning cancels the pending batch. New completions can create a new warning. OS errors are displayed and never automatically retried. Previous-session warnings are discarded on startup; enabling a preference never acts on old download history. No downloaded file opens automatically.

Windows shutdown uses Rava's own cancellable countdown followed by `shutdown /s /t 0`, with no force flag. [Microsoft documents](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/shutdown/) that a nonzero system timeout implies force; Rava avoids that behavior. Sleep uses the Windows Forms suspend API without force. macOS requests Sleep/shutdown through System Events and may ask for Automation permission. The bundle declares a purpose explanation and the [Apple Events entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.automation.apple-events), allowing the OS consent prompt. OS policies and unsaved documents may prevent an action. Rava never changes those permissions or closes applications forcibly.

## راهنمای فارسی

نام‌گذاری هوشمند، نام مناسب فایل را حفظ می‌کند و برای نام‌های نامناسب ویدیو از عنوان ویدیو یا صفحهٔ افزونه استفاده می‌کند. نامی که خودتان ویرایش کنید اولویت دارد.

پنجرهٔ دانلود مستقل و کوچک است و سه تب «پیشرفت»، «تنظیمات» و «جزئیات» دارد. بستن آن دانلود را متوقف نمی‌کند؛ با کلیک روی نام دانلود دوباره باز می‌شود.

در «مدیریت صف‌ها»، هم‌زمانی، ترتیب، زمان شروع/توقف و رفتار پس از پایان کامل صف را تنظیم کنید. «آغاز صف انتخاب‌شده» برنامهٔ زمانی همان صف را کنار می‌گذارد؛ توقف دستی فایل‌ها حفظ می‌شود. زمان‌بندی هنگام اجرای راوا کار می‌کند و سیستم خوابیده را بیدار نمی‌کند.

در تنظیمات، «رفتار پس از تکمیل» شامل هیچ‌کاری‌نکن، بستن راوا، Sleep و خاموشی است. می‌توانید آن را برای یک فایل یا کل صف هم تنظیم کنید. اقدامِ صف تا تکمیل موفق همهٔ فایل‌هایش اجرا نمی‌شود. قبل از اجرا، شمارش معکوس قابل لغو می‌آید؛ «لغو اقدام»، Escape یا بستن هشدار آن را لغو می‌کند. پیش‌فرض غیرفعال است و دانلودهای قدیمی پس از بازکردن برنامه اقدامی ایجاد نمی‌کنند. تنظیمات آزمایشی هیچ Sleep یا خاموشی واقعی روی سیستم اجرا نمی‌کنند.

This release does not resolve YouTube HTTP 403 or add access-control/DRM bypasses. macOS compilation is checked in CI; manual Mac UI and physical power-action verification are not claimed. See the [verification record](qa/smart-downloads-0.8.0/verification.md).
