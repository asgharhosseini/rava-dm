import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "./api";
import { DetailDialog } from "./components";
import { TransferPanel } from "./DownloadDialogs";
import { translator } from "./i18n";
import type { Snapshot } from "./types";
import { EndActionBanner } from "./EndActions";

export function ProgressWindow({ id }: { id: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [onTop, setOnTop] = useState(false);
  const [tab, setTab] = useState<"progress" | "settings" | "details">(
    "progress",
  );
  const initialized = useRef(false);
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await api.snapshot();
        if (stopped) return;
        setSnapshot(value);
        setOnline(true);
        if (!initialized.current) {
          setOnTop(Boolean(value.settings.progress_always_on_top));
          initialized.current = true;
        }
      } catch {
        if (!stopped) setOnline(false);
      }
      if (!stopped) timer = setTimeout(poll, 600);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refreshKey]);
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
  async function run(task: () => Promise<unknown>) {
    setError("");
    try {
      await task();
      refresh();
    } catch (e) {
      setError(String(e));
    }
  }
  const job = snapshot?.downloads.find((j) => j.id === id);
  const close = () => void run(() => api.closeProgress());
  const tabs = ["progress", "settings", "details"] as const;
  return (
    <main
      className="standalone-progress"
      aria-label={t("transferProgress")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <header className="standalone-header">
        <div>
          <h1>
            {t(
              job?.status === "completed"
                ? "completionTitle"
                : "transferProgress",
            )}
          </h1>
          {job && (
            <p
              className="compact-transfer-name"
              title={job.filename}
              dir="auto"
            >
              {job.filename}
            </p>
          )}
        </div>
        <button className="icon-button" aria-label={t("close")} onClick={close}>
          <X size={19} />
        </button>
      </header>
      <nav
        className="standalone-tabs"
        role="tablist"
        aria-label={t("transferProgress")}
      >
        {tabs.map((name, index) => (
          <button
            key={name}
            role="tab"
            id={`transfer-tab-${name}`}
            aria-controls={`transfer-panel-${name}`}
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            onKeyDown={(e) => {
              const step = language === "fa" ? -1 : 1;
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? 2
                    : e.key === "ArrowRight"
                      ? (index + step + 3) % 3
                      : e.key === "ArrowLeft"
                        ? (index - step + 3) % 3
                        : -1;
              if (next >= 0) {
                e.preventDefault();
                setTab(tabs[next]);
                e.currentTarget.parentElement
                  ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                  [next]?.focus();
              }
            }}
          >
            {t(
              name === "progress"
                ? "progressTab"
                : name === "details"
                  ? "detailsTab"
                  : "settings",
            )}
          </button>
        ))}
      </nav>
      {error && (
        <p className="form-error standalone-error" role="alert">
          {error}
        </p>
      )}
      {!online && (
        <div
          className="standalone-connection"
          role={snapshot ? "alert" : "status"}
          aria-busy={!snapshot}
        >
          <p>{t(snapshot ? "offline" : "connecting")}</p>
          <button className="button secondary compact" onClick={refresh}>
            {t("retry")}
          </button>
        </div>
      )}
      <div className="standalone-content">
        <EndActionBanner notice={snapshot?.end_action} t={t} />
        {snapshot && job && (
          <>
            <section
              className="standalone-tab-panel"
              role="tabpanel"
              id="transfer-panel-progress"
              aria-labelledby="transfer-tab-progress"
              hidden={tab !== "progress"}
            >
              <TransferPanel
                view="progress"
                job={job}
                t={t}
                settings={snapshot.settings}
                queues={
                  snapshot.queues ||
                  snapshot.settings.saved_queues || ["Main queue"]
                }
                online={online}
                refresh={refresh}
              />
              {job.status === "completed" && (
                <div className="compact-file-actions">
                  <button
                    className="button primary compact"
                    onClick={() => void run(() => api.openFile(job.id))}
                  >
                    {t("openFile")}
                  </button>
                  <button
                    className="button secondary compact"
                    onClick={() => void run(() => api.openFolder(job.id))}
                  >
                    {t("openFolder")}
                  </button>
                  <button
                    className="button secondary compact"
                    onClick={() => void run(() => api.openWith(job.id))}
                  >
                    {t("openWith")}
                  </button>
                </div>
              )}
            </section>
            <section
              className="standalone-tab-panel"
              role="tabpanel"
              id="transfer-panel-settings"
              aria-labelledby="transfer-tab-settings"
              hidden={tab !== "settings"}
            >
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={onTop}
                  onChange={(e) => {
                    const value = e.target.checked;
                    void run(async () => {
                      await api.progressOnTop(value);
                      setOnTop(value);
                    });
                  }}
                />
                {t("alwaysOnTop")}
              </label>
              <TransferPanel
                view="settings"
                job={job}
                t={t}
                settings={snapshot.settings}
                queues={
                  snapshot.queues ||
                  snapshot.settings.saved_queues || ["Main queue"]
                }
                online={online}
                refresh={refresh}
              />
            </section>
            <section
              className="standalone-tab-panel"
              role="tabpanel"
              id="transfer-panel-details"
              aria-labelledby="transfer-tab-details"
              hidden={tab !== "details"}
            >
              <DetailDialog
                standalone
                detailsOnly
                job={job}
                t={t}
                settings={snapshot.settings}
                queues={
                  snapshot.queues ||
                  snapshot.settings.saved_queues || ["Main queue"]
                }
                online={online}
                refresh={refresh}
                run={(task) => void run(task)}
                onClose={close}
              />
            </section>
          </>
        )}
        {snapshot && !job && (
          <p className="form-error standalone-error" role="alert">
            {t("downloadUnavailable")}
          </p>
        )}
      </div>
      <footer className="standalone-footer">
        <span>{t("closeKeepsDownloading")}</span>
        <button className="button secondary compact" onClick={close}>
          {t("close")}
        </button>
      </footer>
    </main>
  );
}
