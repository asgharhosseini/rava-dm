import { useCallback, useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { RefreshCw } from "lucide-react";
import { Modal } from "./components";
import { isDesktop } from "./api";
import { translator } from "./i18n";
import { bytes } from "./utils";

type Update = { version: string; currentVersion: string; notes: string };
type Progress = {
  phase: "downloading" | "saving" | "installing";
  downloaded: number;
  total: number | null;
};

export function Updater({ language }: { language: "en" | "fa" }) {
  const fa = language === "fa";
  const [update, setUpdate] = useState<Update | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const checkingRef = useRef(false);
  const busyRef = useRef(false);
  const deferred = useRef("");
  const check = useCallback(
    async (manual = false) => {
      if (!isDesktop() || checkingRef.current || busyRef.current) return;
      checkingRef.current = true;
      setChecking(true);
      if (manual) {
        setOpen(true);
        setError("");
        setMessage("");
      }
      try {
        const found = await invoke<Update | null>("check_update");
        setUpdate(found);
        if (
          found &&
          (manual || deferred.current !== found.version) &&
          (manual || !document.querySelector(".modal-backdrop"))
        )
          setOpen(true);
        if (!found && manual)
          setMessage(
            fa ? "آخرین نسخه نصب است." : "You have the latest version.",
          );
      } catch (e) {
        if (manual) setError(String(e)); // Offline checks retry on the next interval.
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    },
    [fa],
  );
  useEffect(() => {
    const startup = setTimeout(() => void check(), 8000);
    const timer = setInterval(() => void check(), 6 * 60 * 60 * 1000);
    return () => {
      clearTimeout(startup);
      clearInterval(timer);
    };
  }, [check]);
  const close = useCallback(() => {
    if (busyRef.current) return;
    deferred.current = update?.version || "";
    setOpen(false);
  }, [update]);
  async function install() {
    busyRef.current = true;
    setBusy(true);
    setError("");
    setProgress(null);
    const channel = new Channel<Progress>();
    channel.onmessage = setProgress;
    try {
      await invoke("install_update", { onEvent: channel });
    } catch (e) {
      setError(String(e));
      setUpdate(null);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="nav-item update-action"
        onClick={() => void check(true)}
        disabled={checking || busy || !isDesktop()}
      >
        <RefreshCw size={16} className={checking ? "spin" : ""} />
        <span>{fa ? "بررسی به‌روزرسانی" : "Check for updates"}</span>
      </button>
      {open && (
        <Modal
          title={fa ? "به‌روزرسانی Rava" : "Update Rava"}
          t={translator(language)}
          onClose={close}
        >
          <div className="update-box">
            {checking && (
              <p role="status">{fa ? "در حال بررسی…" : "Checking GitHub…"}</p>
            )}
            {update && (
              <>
                <strong dir="ltr">
                  {update.currentVersion} → {update.version}
                </strong>
                <pre>{update.notes}</pre>
                <p>
                  {fa
                    ? "پیش از نصب، دانلودهای فعال متوقف و وضعیت آن‌ها ذخیره می‌شود. سپس برنامه دوباره باز می‌شود."
                    : "Active downloads will pause and save their progress before installation. Rava will restart."}
                </p>
              </>
            )}
            {message && <p role="status">{message}</p>}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {busy && (
              <div role="status">
                <p>
                  {progress?.phase === "installing"
                    ? fa
                      ? "در حال نصب…"
                      : "Installing…"
                    : progress?.phase === "saving"
                      ? fa
                        ? "ذخیرهٔ وضعیت دانلودها…"
                        : "Saving download checkpoints…"
                      : fa
                        ? "دریافت و بررسی امضای آپدیت…"
                        : "Downloading and verifying the update…"}
                </p>
                <progress
                  max={progress?.total || undefined}
                  value={progress?.total ? progress.downloaded : undefined}
                />
                {progress && (
                  <span dir="ltr">
                    {bytes(progress.downloaded)}
                    {progress.total ? ` / ${bytes(progress.total)}` : ""}
                  </span>
                )}
              </div>
            )}
            <div className="modal-footer">
              {!busy && (
                <button className="button secondary" onClick={close}>
                  {fa ? "بعداً" : "Later"}
                </button>
              )}
              {busy && progress?.phase !== "installing" && (
                <button
                  className="button secondary"
                  onClick={() => void invoke("cancel_update")}
                >
                  {fa ? "لغو دریافت" : "Cancel download"}
                </button>
              )}
              {!busy && update && (
                <button
                  className="button primary"
                  onClick={() => void install()}
                >
                  {fa ? "آپدیت و راه‌اندازی مجدد" : "Update and restart"}
                </button>
              )}
              {!busy && error && (
                <button
                  className="button primary"
                  onClick={() => void check(true)}
                >
                  {fa ? "تلاش دوباره" : "Try again"}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
