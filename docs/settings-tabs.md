# Main preferences — Rava 0.8.1

Settings uses a compact tab strip, a scrollable content area and persistent Save/Restore defaults controls.

| Tab              | Controls                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Downloads        | Folder, categorization, naming mode, concurrency, connections, speed limit, progress-window defaults and expandable connection/proxy options. |
| Queues           | Remembered/fixed default queue and the existing queue manager: create/rename/delete, profiles, schedules and start/pause/resume.              |
| Browser          | Chrome setup, extension download/guide and Native Messaging registration. Capture/excluded-site options remain in the extension popup.        |
| After completion | Default completion action, cancellable countdown, completion notices and a shortcut to queue settings.                                        |
| Appearance       | Language and system/light/dark theme.                                                                                                         |

Application preferences share one draft across tabs. Save commits that draft; an invalid field opens its tab and receives focus. Failed saves keep the draft. Browser registration, queue editing and queue actions keep their own buttons and save immediately, independently of the preferences draft. Opening Chrome setup and returning preserves unfinished input. Restore defaults still asks for confirmation and preserves queue definitions, holds and history.

Use Left/Right, Home and End while focused on a tab. Arrow direction follows Persian RTL. On narrow windows the tab strip scrolls horizontally; long panel content scrolls while Save/Restore remain visible. Unselected panels stay mounted so browser and queue drafts also survive switching.

## فارسی

تنظیمات اصلی پنج تب دارد: «دانلود»، «صف‌ها»، «مرورگر»، «رفتار پس از تکمیل» و «ظاهر». گزینه‌های اتصال و پراکسی زیر «اتصال» باز می‌شوند. دکمه‌های ذخیره و بازگردانی همیشه پایین صفحه در دسترس‌اند.

ویرایش تنظیمات برنامه با تعویض تب حفظ می‌شود. با زدن «ذخیرهٔ تغییرات»، همهٔ ویرایش‌های تنظیمات برنامه اعمال می‌شوند؛ اگر فیلدی نامعتبر باشد، همان تب باز می‌شود و فیلد مشخص می‌شود. ثبت مرورگر و عملیات مدیریت صف دکمه‌های مستقل دارند و فوراً ذخیره می‌شوند. خطای ذخیره یا برگشت از راه‌اندازی Chrome، ویرایش‌های دیگر را پاک نمی‌کند. بازگردانی پیش‌فرض همچنان نیاز به تأیید دارد و صف‌ها، توقف‌ها و سابقه را نگه می‌دارد.

[Design](settings-tabs-design.md) · [Verification](qa/settings-tabs-0.8.1/verification.md) · [Downloads](https://github.com/asgharhosseini/rava-dm/releases/tag/v0.8.1)
