# نصب افزونهٔ کروم راوا

[دانلود Rava Connect برای Chrome](https://github.com/asgharhosseini/rava-dm/releases/download/rava-connect-v0.1.1/Rava-Connect-Chrome-0.1.1.zip)

این بسته با Rava دسکتاپ نسخهٔ ۰٫۱٫۰ و بالاتر سازگار است. نیازی به نصب Rust یا Node.js ندارد.

۱. فایل ZIP را در یک پوشهٔ ثابت استخراج کنید. آن پوشه را بعد از نصب حذف نکنید.

۲. در کروم آدرس `chrome://extensions` را باز کنید و **Developer mode** را روشن کنید.

۳. روی **Load unpacked** بزنید و پوشه‌ای را انتخاب کنید که فایل `manifest.json` در آن قرار دارد.

۴. در برنامهٔ Rava، بخش «افزونهٔ مرورگر» را باز کنید، Chrome را انتخاب و این شناسه را وارد کنید:

```text
pflndnpfhbbcdhpfedfhcflboddfpojp
```

۵. روی «اتصال مرورگر» بزنید. سپس از منوی افزونه‌های کروم، Rava Connect را باز کنید و **Check connection** را بزنید. نتیجه باید Connected باشد.

۶. از منوی راست‌کلیک روی لینک‌ها، **Download with Rava** را انتخاب کنید یا لینک را در پنجرهٔ افزونه وارد کنید. برای پردازش دانلودها، برنامهٔ Rava باز بماند.

افزونه در Chrome Web Store منتشر نشده است؛ نصب از ZIP با روش استاندارد Load unpacked انجام می‌شود. کلید موجود در manifest عمومی است و فقط شناسهٔ افزونه را ثابت نگه می‌دارد. بستهٔ CRX با نصب اجباری یا تغییر سیاست‌های امنیتی مرورگر استفاده نمی‌شود.

دریافت خودکار ابتدا خاموش است و می‌توان آن را از پنجرهٔ افزونه فعال کرد. در این نسخه، cookieها و درخواست‌های POST منتقل نمی‌شوند؛ لینک‌های مستقیم HTTP/HTTPS پشتیبانی می‌شوند.

اگر اتصال برقرار نشد، بررسی کنید برنامهٔ اصلی نصب است و شناسه درست وارد شده. راه جایگزین ثبت میزبان از پوشهٔ نصب برنامه:

```powershell
.\rava-native.exe --register --browser chrome --extension-id pflndnpfhbbcdhpfedfhcflboddfpojp
```

[گیت‌هاب سازنده](https://github.com/asgharhosseini) · [حمایت مالی](https://donofa.ir/asgharhosseiniv)
