<p align="center"><img src="public/rava.svg" width="80" alt="نشان راوا"></p>
<h1 align="center">راوا — Rava Download Manager</h1>
<p align="center">دانلودمنیجر متن‌باز با هستهٔ Rust، رابط Tauri و افزونهٔ مرورگر</p>
<p align="center"><a href="https://github.com/asgharhosseini/rava-dm/releases">دریافت نسخهٔ قابل نصب</a> · <a href="README.md">English</a> · <a href="https://donofa.ir/asgharhosseiniv">حمایت مالی</a> · <a href="https://github.com/asgharhosseini">گیت‌هاب سازنده</a></p>

راوا پروژه‌ای مستقل با مجوز MIT است. رابط فارسی و انگلیسی، راست‌به‌چپ و پوستهٔ روشن و تیره دارد. نسخهٔ فعلی آلفاست؛ جدول دقیق امکانات و محدودیت‌ها در [ماتریس قابلیت‌ها](docs/feature-matrix.md) آمده است.

![اجرای واقعی راوا در ویندوز با رابط فارسی](docs/qa/native-windows-persian.png)

## نصب و استفاده

از [صفحهٔ انتشارها](https://github.com/asgharhosseini/rava-dm/releases)، فایل نصب ویندوز با پسوند `setup.exe` یا بستهٔ قابل‌حمل را دریافت کنید. برای مک، فایل DMG یا آرشیو برنامه منتشر می‌شود. در بستهٔ مک، معماری Intel و Apple Silicon پوشش داده می‌شود. کاربران نسخهٔ آماده به نصب Rust و Node نیاز ندارند.

بسته‌های این آلفا امضای تجاری ویندوز و notarization اپل ندارند. سیستم‌عامل ممکن است پیام ناشناس‌بودن ناشر نمایش دهد. وضعیت ساخت هر خروجی را در همان صفحهٔ انتشار ببینید؛ وجود تنظیمات مک، به معنی آزمون دستی نصب روی مک نیست.

برنامه را باز کنید، «دانلود جدید» را بزنید و لینک HTTP یا HTTPS را وارد کنید. برای دریافت گروهی، هر لینک را در یک خط قرار دهید. با بستن پنجره، برنامه در Tray یا Menu Bar باقی می‌ماند؛ برای خروج کامل از منوی آن «Quit Rava» را انتخاب کنید.

برای کروم، [بستهٔ مستقل Rava Connect 0.1.1](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.1.1/Rava-Connect-Chrome-0.1.1.zip) را دریافت کنید و [راهنمای فارسی نصب](docs/chrome-extension.fa.md) را دنبال کنید. پس از بارگذاری افزونه، در بخش «افزونهٔ مرورگر» برنامه، مرورگر و شناسهٔ افزونه را ثبت کنید. [راهنمای اتصال](docs/browser-extension.md) مراحل Chrome، Edge و Firefox را توضیح می‌دهد. افزونهٔ Firefox در این آلفا موقت و بدون امضای موزیلاست.

## امکانات پیاده‌سازی‌شده

- دانلود HTTP/HTTPS با قطعه‌های موازی و کنترل صحت پاسخ Range.
- توقف و ادامه با checkpoint پایدار، بازیابی پس از خروج و بررسی هویت فایل پیش از ادامه.
- جلوگیری از بازنویسی فایل موجود و بررسی SHA-256 اختیاری.
- صف‌های نام‌دار، زمان‌بندی یک‌باره، دسته‌بندی خودکار، ورود لینک گروهی و جست‌وجو.
- محدودیت سرعت هر دانلود، تنظیم هم‌زمانی و پراکسی HTTP/SOCKS5 بدون ذخیرهٔ رمز.
- افزونهٔ Chromium و Firefox، منوی راست‌کلیک، انتخاب لینک‌های صفحه و دریافت خودکار اختیاری.
- ابزار خط فرمان و رابط فارسی با RTL.

هنوز هم‌ارزی کامل با IDM وجود ندارد. FTP، احراز هویت سازمانی، انتقال cookie و POST، Site Grabber کامل، پردازش HLS/DASH، پل بومی Safari، زمان‌بندی تکرارشونده و به‌روزرسانی خودکار در این نسخه پیاده نشده‌اند.

## اجرای پروژه از سورس

Node.js 22 یا بالاتر، Rust stable و [پیش‌نیازهای Tauri](https://v2.tauri.app/start/prerequisites/) را نصب کنید. ویندوز به MSVC و Windows SDK و مک به ابزارهای Xcode نیاز دارد.

```sh
npm ci
npm run build
npm run cargo -- test -p rava-core --locked
npm test
npm run desktop
```

برای ساخت نصاب، `npm run desktop:build` را اجرا کنید. دستور `npm run dev` فقط پیش‌نمایش مرورگر است و موتور دانلود در آن اجرا نمی‌شود.

ساخته‌شده توسط [اصغر حسینی](https://github.com/asgharhosseini). [حمایت از توسعهٔ راوا](https://donofa.ir/asgharhosseiniv).
