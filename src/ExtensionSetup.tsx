import { useEffect, useState } from "react";
import { api, isDesktop } from "./api";
import { Modal } from "./components";
import { translator } from "./i18n";

export function ExtensionSetup({
  language,
  ready,
  manual,
  onManualDone,
}: {
  language: "en" | "fa";
  ready: boolean;
  manual: boolean;
  onManualDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [available, setAvailable] = useState(true);
  const [directory, setDirectory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fa = language === "fa";
  const text = (en: string, faText: string) => (fa ? faText : en);
  useEffect(() => {
    if (!ready || !isDesktop()) return;
    let active = true;
    api
      .extensionSetupStatus()
      .then((s) => {
        if (active) {
          setAvailable(s.chrome_available);
          setPending(s.should_prompt);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ready]);
  useEffect(() => {
    if (!ready || !isDesktop()) return;
    const timer = setInterval(() => {
      if (
        (manual || pending) &&
        !open &&
        !document.querySelector(".modal-backdrop")
      ) {
        setOpen(true);
        setPending(false);
        onManualDone();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [ready, manual, pending, open, onManualDone]);
  const dismiss = async (decision: "later" | "never") => {
    if (busy) return;
    try {
      if (!directory) await api.extensionSetupDismiss(decision);
      setOpen(false);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  };
  if (!open) return null;
  return (
    <Modal
      title={text(
        "Install Rava Connect for Chrome?",
        "افزونهٔ Rava روی کروم نصب شود؟",
      )}
      t={translator(language)}
      onClose={() => void dismiss("later")}
    >
      <div className="dialog-form">
        {!directory ? (
          <>
            <p>
              {text(
                "Connect Chrome downloads and video buttons to Rava. Prepare the extension and browser connection now?",
                "برای ارسال دانلودها و نمایش دکمهٔ دانلود ویدیو، افزونه و اتصال کروم آماده شوند؟",
              )}
            </p>
            <p className="field-hint">
              {text(
                "Nothing is installed before you agree. This developer package requires Load unpacked in Chrome; Rava prepares the files and connection, and Chrome controls the final installation.",
                "پیش از موافقت شما چیزی نصب نمی‌شود. این نسخهٔ توسعه‌دهنده در کروم به Load unpacked نیاز دارد؛ Rava فایل‌ها و اتصال را آماده می‌کند و مرحلهٔ نهایی نصب در کروم انجام می‌شود.",
              )}
            </p>
            {!available && (
              <p role="alert">
                {text(
                  "Google Chrome was not found. Install Chrome, then retry from Browser extension.",
                  "گوگل کروم پیدا نشد؛ پس از نصب کروم، از بخش افزونهٔ مرورگر دوباره اقدام کنید.",
                )}
              </p>
            )}
          </>
        ) : (
          <>
            <p>
              {text(
                "Files and native connection are ready. Finish installation in Chrome:",
                "فایل‌ها و اتصال بومی آماده‌اند. نصب را در کروم کامل کنید:",
              )}
            </p>
            <ol>
              <li>
                {text(
                  "Enable Developer mode in chrome://extensions.",
                  "در chrome://extensions گزینهٔ Developer mode را روشن کنید.",
                )}
              </li>
              <li>
                {text(
                  "Choose Load unpacked and select this folder:",
                  "Load unpacked را بزنید و این پوشه را انتخاب کنید:",
                )}
              </li>
            </ol>
            <input
              aria-label={text("Extension folder", "پوشهٔ افزونه")}
              dir="ltr"
              readOnly
              value={directory}
              onFocus={(e) => e.target.select()}
            />
            <p className="field-hint">
              {text(
                "Already installed? Click Reload on Rava Connect instead. Then open its panel and choose Check connection. Preparing files does not mean Chrome has enabled the extension.",
                "اگر افزونه قبلاً نصب شده، روی Reload آن کلیک کنید. سپس در پنل افزونه Check connection را بزنید. آماده‌سازی فایل‌ها به معنی فعال شدن افزونه در کروم نیست.",
              )}
            </p>
            <div className="form-grid">
              <button
                className="button secondary"
                onClick={() =>
                  void api
                    .extensionSetupOpen("chrome")
                    .catch((e) => setError(String(e)))
                }
              >
                {text("Open Chrome", "باز کردن کروم")}
              </button>
              <button
                className="button secondary"
                onClick={() =>
                  void api
                    .extensionSetupOpen("folder")
                    .catch((e) => setError(String(e)))
                }
              >
                {text("Open extension folder", "باز کردن پوشهٔ افزونه")}
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          {!directory && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void dismiss("never")}
            >
              {text("Don't ask again", "دیگر نپرس")}
            </button>
          )}
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void dismiss("later")}
          >
            {directory ? text("Close", "بستن") : text("Later", "بعداً")}
          </button>
          {!directory && (
            <button
              className="button primary"
              disabled={busy || !available}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const folder = await api.extensionSetupPrepare();
                  setDirectory(folder);
                  await api.extensionSetupOpen("chrome");
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy
                ? text("Preparing…", "در حال آماده‌سازی…")
                : text("Yes, prepare installation", "بله، نصب را آماده کن")}
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
