import { useEffect, useState } from "react";
import { Power } from "lucide-react";
import { api } from "./api";
import type { T } from "./components";
import type { EndAction, EndNotice, Snapshot } from "./types";
import { translator } from "./i18n";

export function EndActionOptions({
  t,
  inherit = false,
}: {
  t: T;
  inherit?: boolean;
}) {
  return (
    <>
      {inherit && <option value="">{t("inheritEndAction")}</option>}
      <option value="none">{t("endNone")}</option>
      <option value="quit">{t("endQuit")}</option>
      <option value="sleep">{t("endSleep")}</option>
      <option value="shutdown">{t("endShutdown")}</option>
    </>
  );
}
export function endActionLabel(action: EndAction, t: T) {
  return t(
    action === "quit"
      ? "endQuit"
      : action === "sleep"
        ? "endSleep"
        : action === "shutdown"
          ? "endShutdown"
          : "endNone",
  );
}

export function EndActionBanner({
  notice,
  t,
}: {
  notice?: EndNotice | null;
  t: T;
}) {
  const [error, setError] = useState("");
  if (!notice) return null;
  return (
    <div className="end-action-banner" role="status">
      <span>
        {t("endPending")}: {endActionLabel(notice.event.action, t)}
      </span>
      <button
        className="button secondary compact"
        onClick={() =>
          void api.cancelEndAction().catch((e) => setError(String(e)))
        }
      >
        {t("cancelEndAction")}
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

export function EndActionWindow() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await api.snapshot();
        if (stopped) return;
        setSnapshot(value);
        setOnline(true);
        setClock(Date.now());
      } catch {
        if (!stopped) setOnline(false);
      }
      if (!stopped) timer = setTimeout(poll, 400);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  const language =
    snapshot?.settings.language ||
    (localStorage.getItem("rava-language") === "fa" ? "fa" : "en");
  const t = translator(language);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "fa" ? "rtl" : "ltr";
    document.documentElement.dataset.theme =
      snapshot?.settings.theme || "system";
  }, [language, snapshot?.settings.theme]);
  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.cancelEndAction();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  const notice = snapshot?.end_action;
  const seconds = notice?.execute_at
    ? Math.max(0, notice.execute_at - Math.floor(clock / 1000))
    : null;
  return (
    <main
      className="end-action-window"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          void cancel();
        }
      }}
    >
      <header>
        <Power size={22} />
        <h1>{t("endActionTitle")}</h1>
      </header>
      {notice ? (
        <>
          <strong>{endActionLabel(notice.event.action, t)}</strong>
          <p className="end-action-name" dir="auto">
            {notice.event.name}
          </p>
          <p role={notice.error ? "alert" : "status"}>
            {!online
              ? t("offline")
              : notice.error
                ? t("endActionFailed")
                : seconds === null
                  ? t("endWaiting")
                  : `${t("endCountdown")}: ${seconds} ${t("seconds")}`}
          </p>
          {notice.error && <p className="form-error">{notice.error}</p>}
        </>
      ) : (
        <p role="status">{snapshot ? t("endNoPending") : t("connecting")}</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button
          autoFocus
          className="button primary"
          disabled={busy}
          onClick={() => void cancel()}
        >
          {t("cancelEndAction")}
        </button>
      </footer>
    </main>
  );
}
