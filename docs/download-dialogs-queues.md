# Download dialogs and queues — Rava 0.7.1

[پرامپت اجرایی ورود متن](text-import-prompt.fa.md)

Click a download's filename to inspect its current bytes, speed, remaining time, connections and segments. Unknown file sizes use indeterminate progress. Closing this window leaves the transfer running. Pause/resume/retry and destination queue controls are available here. Per-file connection and speed changes checkpoint an active HTTP file before applying; an empty limit inherits the global preference and zero speed means unlimited. Streaming connections and speed limits remain unavailable.

Newly completed transfers show one dialog at a time with **Open file**, **Show in folder**, **Open with…** and **Close**. Files never open automatically. Open with uses a native file chooser to select an `.exe` on Windows or an `.app` on macOS; cancelling keeps the dialog open. A missing file shows an error. **Do not show this dialog again** persists; re-enable **Show a dialog when a download completes** in Settings. Existing history does not generate dialogs when Rava starts. Notifications wait while another dialog or input is in use.

**Manage queues** creates, renames, pauses and removes queues. The main queue cannot be renamed or deleted. Removing a populated queue requires a destination; existing download files stay on disk. Pending download reviews and remembered/default queue references follow the reassignment.

Use a row's checkbox or **Select all visible downloads**, then **Move selected downloads**. Selection remains fixed when a search hides rows. Moving a running transfer saves its checkpoint before continuing; a held destination keeps it paused. A manually paused download stays paused. Moving completed history does not move the physical file. Scheduled start times are kept.

Settings group defaults, transfer limits, connection/proxy, completion notices, appearance and queue management. New downloads can use the last chosen queue or a fixed default. **Restore default settings** requires confirmation and keeps queue definitions, holds and history. Unsaved edits stay in the form while the engine polls. Stale forms cannot restore deleted queue names or release holds.

## راهنمای فارسی

روی نام دانلود بزنید تا پنجرهٔ پیشرفت باز شود. حجم دریافت‌شده، سرعت، زمان باقی‌مانده، اتصال‌ها و قطعه‌ها از موتور دانلود خوانده می‌شوند. برای حجم نامشخص، نوار پیشرفت بدون درصد نمایش داده می‌شود. بستن پنجره دانلود را متوقف نمی‌کند. تغییر تعداد اتصال یا سرعت یک دانلود HTTP فعال، ابتدا پیشرفت را ذخیره می‌کند. محدودیت خالی از تنظیمات عمومی استفاده می‌کند و سرعت صفر یعنی نامحدود.

پنجرهٔ پایان دانلود، «باز کردن فایل»، «نمایش در پوشه»، «باز کردن با…» و «بستن» دارد. در «باز کردن با…» برنامهٔ موردنظر را از پنجرهٔ بومی انتخاب کنید؛ فایل خودکار اجرا نمی‌شود. گزینهٔ «دیگر این پنجره را نمایش نده» ذخیره می‌شود و در تنظیمات دوباره قابل فعال‌کردن است. دانلودهای قدیمی هنگام بازکردن برنامه اعلان تازه نمی‌سازند.

در «مدیریت صف‌ها» صف بسازید، نامش را عوض کنید یا آن را حذف کنید. برای حذف صف دارای آیتم، صف مقصد را مشخص کنید؛ فایل‌ها حذف نمی‌شوند. صف اصلی قابل حذف یا تغییر نام نیست. با انتخاب چند ردیف و «انتقال دانلودهای انتخاب‌شده»، انتقال گروهی انجام می‌شود. انتخاب‌ها با جست‌وجو از بین نمی‌روند. دانلودِ دستی متوقف‌شده پس از انتقال خودکار شروع نمی‌شود و صف مقصد متوقف، دانلود را اجرا نمی‌کند. انتقال آیتم کامل‌شده فقط عضویت صف را تغییر می‌دهد، نه مسیر فایل روی دیسک.

در تنظیمات، صف پیش‌فرض یا استفاده از آخرین صف انتخاب‌شده را تعیین کنید. بازگردانی تنظیمات پیش‌فرض به تأیید نیاز دارد و صف‌ها، توقف صف‌ها و سابقه را نگه می‌دارد.

## Import a download list from text

In New download, paste a list or choose Import links for a UTF-8 TXT file. Select newline, whitespace, Persian/English comma or semicolon, or a literal custom separator of 1–32 characters. Newlines are also accepted with comma, semicolon and custom modes. The separator must not occur inside your URLs. Extract links from surrounding text instead recognizes explicit URL tokens bounded by whitespace, quotes or angle brackets. It keeps punctuation exactly and does not parse Markdown/HTML structure. Inspect the preview for punctuation adjacent to a link.

The form displays valid, duplicate and invalid counts. Nothing is submitted until you choose Review download. Invalid entries block intake unless you explicitly select Import valid links only. Exact duplicates are removed; existing history duplicates can still be rejected by the engine and remain editable for retry. Text is limited to 1 MiB and 100 unique valid URLs per batch (at most 1,000 input entries). URLs and query parameters are never rewritten. Each accepted URL still requires the existing filename/folder/queue confirmation.

در «دانلود جدید»، متن را بچسبانید یا فایل TXT با کدگذاری UTF-8 انتخاب کنید. جداکنندهٔ خط جدید، فاصله/تب، ویرگول یا نقطه‌ویرگول فارسی/انگلیسی و جداکنندهٔ دلخواه در دسترس است. گزینهٔ «استخراج لینک از میان متن» لینک‌های صریح را از متن پیدا می‌کند؛ نشانه‌گذاری اطراف لینک را در پیش‌نمایش بررسی کنید. تعداد معتبرها، تکراری‌ها و موارد نامعتبر نمایش داده می‌شود. ردکردن نامعتبرها به انتخاب صریح شما نیاز دارد. محدودیت هر نوبت ۱۰۰ لینک یکتا و حجم متن ۱ مگابایت است. لینک‌ها بازنویسی نمی‌شوند و هر دانلود همچنان پیش‌نمایش و تأیید جداگانه دارد.
