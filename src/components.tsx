import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  FolderOpen,
  Github,
  Heart,
  Link2,
  LoaderCircle,
  Puzzle,
  Upload,
  X,
} from "lucide-react";
import { api, isDesktop } from "./api";
import { translator, type TranslationKey } from "./i18n";
import type { Download, Settings } from "./types";
import { bytes, hostname, parseUrls, remaining } from "./utils";
import { TransferPanel } from "./DownloadDialogs";

export type T = ReturnType<typeof translator>;

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  role = "dialog",
  t,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  role?: "dialog" | "alertdialog";
  t: T;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = ref.current!;
    const focusable = () =>
      [
        ...root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea, select, a[href], summary, [tabindex="0"]',
        ),
      ].filter((el) => el.getClientRects().length > 0);
    const initial =
      root.querySelector<HTMLElement>(
        "[data-dialog-initial-focus]:not([disabled])",
      ) || focusable()[0];
    initial?.focus();
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key === "Tab") {
        const elements = focusable();
        const first = elements[0],
          last = elements.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    root.addEventListener("keydown", key);
    return () => {
      root.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal ${wide ? "modal-wide" : ""}`}
        role={role}
        aria-modal="true"
        aria-labelledby="dialog-title"
      >
        <header className="modal-header">
          <h2 id="dialog-title">{title}</h2>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label={t("close")}
          >
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export async function chooseDirectory(): Promise<string | null> {
  if (!isDesktop()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const directory = await open({ directory: true, multiple: false });
  return typeof directory === "string" ? directory : null;
}

export function AddDialog({
  t,
  onClose,
  onDone,
}: {
  t: T;
  onClose: () => void;
  onDone: () => void;
}) {
  const [urls, setUrls] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Modal title={t("newDownload")} onClose={onClose} t={t}>
      <form
        className="dialog-form"
        onSubmit={async (event: FormEvent) => {
          event.preventDefault();
          setError("");
          if (!isDesktop()) {
            setError(t("desktopRequired"));
            return;
          }
          let values: string[];
          try {
            values = parseUrls(urls);
          } catch (e) {
            setError(t((e as Error).message as TranslationKey));
            return;
          }
          setBusy(true);
          const failed: string[] = [];
          const errors: string[] = [];
          for (const url of values) {
            try {
              await api.add({ url });
            } catch (e) {
              failed.push(url);
              errors.push(String(e));
            }
          }
          setBusy(false);
          if (failed.length) {
            setUrls(failed.join("\n"));
            setError(
              (failed.length < values.length ? t("partialAdd") + " " : "") +
                [...new Set(errors)].join(" · "),
            );
          } else onDone();
        }}
      >
        <div className="field-label-row">
          <label htmlFor="urls">{t("url")}</label>
          <button
            type="button"
            className="text-button"
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={14} />
            {t("import")}
          </button>
        </div>
        <textarea
          id="urls"
          dir="ltr"
          className="url-input"
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          placeholder="https://example.com/file.zip"
          rows={4}
          maxLength={1024 * 1024}
          required
        />
        <p className="field-hint">{t("urlHint")}</p>
        <input
          type="file"
          ref={inputRef}
          hidden
          accept=".txt,text/plain"
          aria-label={t("import")}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              if (file.size > 1024 * 1024) setError(t("tooManyUrls"));
              else setUrls(await file.text());
            }
          }}
        />
        <p className="info-note">
          {t("newDownload") === "New download"
            ? "Review the filename, folder, queue and transfer options before starting."
            : "پیش از شروع، نام فایل، مسیر، صف و تنظیمات دریافت را بررسی می‌کنید."}
        </p>
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        <footer className="modal-footer">
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
            disabled={busy}
          >
            {t("cancel")}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <ArrowDownToLine size={17} />
            )}{" "}
            {t("newDownload") === "New download"
              ? "Review download"
              : "پیش‌نمایش دانلود"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export function SettingsView({
  settings,
  t,
  onSave,
  onReset,
  queues,
  onManageQueues,
}: {
  settings: Settings;
  t: T;
  onSave: (settings: Settings) => Promise<void>;
  onReset: () => Promise<Settings>;
  queues: string[];
  onManageQueues: () => void;
}) {
  const [form, setForm] = useState(settings);
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) setForm(settings);
  }, [settings]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  function field<K extends keyof Settings>(key: K, value: Settings[K]) {
    dirty.current = true;
    setForm((previous) => ({ ...previous, [key]: value }));
  }
  return (
    <section className="settings-page">
      <div className="page-eyebrow">RAVA / {t("settings")}</div>
      <h1>{t("preferences")}</h1>
      <p className="page-subtitle">{t("preferencesText")}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!isDesktop()) {
            setError(t("desktopRequired"));
            return;
          }
          setBusy(true);
          setError("");
          try {
            await onSave(form);
            dirty.current = false;
          } catch (e) {
            setError(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <section className="settings-section">
          <h2>{t("general")}</h2>
          <label htmlFor="settings-directory">{t("destination")}</label>
          <div className="input-action">
            <FolderOpen size={18} />
            <input
              id="settings-directory"
              dir="ltr"
              value={form.download_dir}
              required
              onChange={(e) => field("download_dir", e.target.value)}
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const path = await chooseDirectory();
                  if (path) field("download_dir", path);
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              {t("browse")}
            </button>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.categorize}
              onChange={(e) => field("categorize", e.target.checked)}
            />
            {t("categorize")}
          </label>
          <label htmlFor="default-queue">{t("defaultQueue")}</label>
          <select
            id="default-queue"
            disabled={form.remember_last_queue !== false}
            value={
              queues.includes(form.default_queue || "Main queue")
                ? form.default_queue || "Main queue"
                : settings.default_queue || "Main queue"
            }
            onChange={(e) => field("default_queue", e.target.value)}
          >
            {queues.map((q) => (
              <option key={q} value={q}>
                {q === "Main queue" ? t("mainQueue") : q}
              </option>
            ))}
          </select>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.remember_last_queue !== false}
              onChange={(e) => field("remember_last_queue", e.target.checked)}
            />
            {t("rememberLastQueue")}
          </label>
        </section>
        <section className="settings-section">
          <h2>{t("transfers")}</h2>
          <div className="form-grid">
            <div>
              <label htmlFor="max-downloads">{t("maxDownloads")}</label>
              <input
                id="max-downloads"
                type="number"
                min="1"
                max="16"
                required
                value={form.max_downloads}
                onChange={(e) => field("max_downloads", Number(e.target.value))}
              />
            </div>
            <div>
              <label htmlFor="connections">{t("connections")}</label>
              <input
                id="connections"
                type="number"
                min="1"
                max="16"
                required
                value={form.connections}
                onChange={(e) => field("connections", Number(e.target.value))}
              />
            </div>
          </div>
          <label htmlFor="speed-limit">{t("speedLimit")}</label>
          <input
            id="speed-limit"
            type="number"
            min="0"
            max="1000000000"
            required
            value={form.speed_limit_kib}
            onChange={(e) => field("speed_limit_kib", Number(e.target.value))}
          />
          <p className="field-hint">{t("unlimited")}</p>
        </section>
        <section className="settings-section">
          <h2>{t("connectionSettings")}</h2>
          <label htmlFor="proxy">{t("proxy")}</label>
          <input
            id="proxy"
            dir="ltr"
            value={form.proxy ?? ""}
            placeholder="socks5://127.0.0.1:1080"
            onChange={(e) => field("proxy", e.target.value || null)}
          />
          <p className="field-hint">{t("proxyHint")}</p>
        </section>
        <section className="settings-section">
          <h2>{t("notifications")}</h2>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.show_completion_dialogs !== false}
              onChange={(e) =>
                field("show_completion_dialogs", e.target.checked)
              }
            />
            {t("showCompletion")}
          </label>
          <p className="field-hint">{t("completionPreferenceHint")}</p>
        </section>
        <section className="settings-section">
          <h2>{t("appearance")}</h2>
          <div className="form-grid">
            <div>
              <label htmlFor="language">{t("language")}</label>
              <select
                id="language"
                value={form.language}
                onChange={(e) =>
                  field("language", e.target.value as Settings["language"])
                }
              >
                <option value="en">English</option>
                <option value="fa">فارسی</option>
              </select>
            </div>
            <div>
              <label htmlFor="theme">{t("theme")}</label>
              <select
                id="theme"
                value={form.theme}
                onChange={(e) =>
                  field("theme", e.target.value as Settings["theme"])
                }
              >
                <option value="system">{t("system")}</option>
                <option value="light">{t("light")}</option>
                <option value="dark">{t("dark")}</option>
              </select>
            </div>
          </div>
        </section>
        <section className="settings-section">
          <h2>{t("queues")}</h2>
          <button
            className="button secondary"
            type="button"
            onClick={onManageQueues}
          >
            {t("manageQueues")}
          </button>
        </section>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="settings-save">
          <p className="field-hint">{t("settingsHint")}</p>
          <button className="button primary" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Check size={17} />
            )}
            {t("save")}
          </button>
        </div>
        <button
          className="button secondary reset-preferences"
          type="button"
          disabled={busy || !isDesktop()}
          onClick={() => setResetOpen(true)}
        >
          {t("resetPreferences")}
        </button>
      </form>
      {resetOpen && (
        <Modal
          title={t("resetPreferences")}
          t={t}
          role="alertdialog"
          onClose={() => {
            if (!busy) setResetOpen(false);
          }}
        >
          <div className="confirmation-body">
            <p>{t("resetPreferencesHint")}</p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <footer className="modal-footer">
              <button
                className="button secondary"
                disabled={busy}
                data-dialog-initial-focus
                onClick={() => setResetOpen(false)}
              >
                {t("cancel")}
              </button>
              <button
                className="button danger"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    const defaults = await onReset();
                    dirty.current = false;
                    setForm(defaults);
                    setResetOpen(false);
                  } catch (e) {
                    setError(String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t("resetPreferences")}
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </section>
  );
}

export function ExtensionsView({ t }: { t: T }) {
  const [browser, setBrowser] = useState("chrome");
  const [extensionId, setExtensionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState(false);
  return (
    <section className="info-page">
      <div className="feature-symbol">
        <Puzzle size={32} />
      </div>
      <div className="page-eyebrow">RAVA CONNECT</div>
      <h1>{t("extensionTitle")}</h1>
      <p className="page-subtitle">{t("extensionText")}</p>
      <div className="browser-badges">
        <span>Chrome</span>
        <span>Edge</span>
        <span>Firefox</span>
        <span>Brave</span>
        <span>Opera</span>
      </div>
      <ol className="setup-steps">
        {[1, 2, 3].map((n) => (
          <li key={n}>
            <span className="step-number">0{n}</span>
            <div>
              <h2>{t(`extensionStep${n}` as TranslationKey)}</h2>
              <p>{t(`extensionStep${n}Text` as TranslationKey)}</p>
            </div>
          </li>
        ))}
      </ol>
      <button
        className="button secondary"
        onClick={async () => {
          try {
            await api.external("releases");
          } catch (e) {
            setError(true);
            setFeedback(String(e));
          }
        }}
      >
        <ArrowDownToLine size={17} />
        {t("extensionDownload")}
        <ArrowUpRight size={14} />
      </button>
      <form
        className="registration-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(false);
          setFeedback("");
          if (!isDesktop()) {
            setError(true);
            setFeedback(t("desktopRequired"));
            return;
          }
          setBusy(true);
          try {
            await api.registerBrowser(browser, extensionId.trim());
            setFeedback(t("registered"));
          } catch (e) {
            setError(true);
            setFeedback(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor="browser">{t("browser")}</label>
        <select
          id="browser"
          value={browser}
          onChange={(e) => setBrowser(e.target.value)}
        >
          {["chrome", "edge", "firefox", "brave", "opera", "chromium"].map(
            (name) => (
              <option key={name} value={name}>
                {name.charAt(0).toUpperCase() + name.slice(1)}
              </option>
            ),
          )}
        </select>
        {browser !== "firefox" && (
          <>
            <label htmlFor="extension-id">{t("extensionId")}</label>
            <input
              id="extension-id"
              dir="ltr"
              value={extensionId}
              onChange={(e) => setExtensionId(e.target.value)}
              pattern="[a-p]{32}"
              maxLength={32}
              required
              placeholder="abcdefghijklmnopqrstuvwxyzabcdef"
            />
          </>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Puzzle size={16} />
          )}
          {t("registerHost")}
        </button>
        {feedback && (
          <p
            className={error ? "form-error" : "info-note"}
            role={error ? "alert" : "status"}
          >
            {feedback}
          </p>
        )}
      </form>
      <p className="info-note">{t("extensionPrivacy")}</p>
      <p className="field-hint">{t("safariNote")}</p>
    </section>
  );
}

export function AboutView({
  t,
  version,
  run,
}: {
  t: T;
  version: string;
  run: (task: () => Promise<unknown>) => void;
}) {
  return (
    <section className="about-page">
      <img src="/rava.svg" width="88" height="88" alt="Rava" />
      <h1>
        Rava<span>{t("app")}</span>
      </h1>
      <p className="page-subtitle">{t("aboutText")}</p>
      <div className="version-badge">
        {t("version")} {version}
      </div>
      <p>{t("by")}</p>
      <p className="field-hint">{t("openSource")}</p>
      <div className="about-actions">
        <button
          className="button secondary"
          onClick={() => run(() => api.external("github"))}
        >
          <Github size={18} />
          {t("openGithub")}
          <ArrowUpRight size={15} />
        </button>
        <button
          className="button primary"
          onClick={() => run(() => api.external("donate"))}
        >
          <Heart size={18} />
          {t("donate")}
        </button>
      </div>
      <p className="support-description">{t("supportText")}</p>
    </section>
  );
}

export function DetailDialog({
  job,
  t,
  onClose,
  run,
  refresh,
  settings,
  queues,
  online,
}: {
  job: Download;
  t: T;
  onClose: () => void;
  run: (task: () => Promise<unknown>) => void;
  refresh: () => void;
  settings: Settings;
  queues: string[];
  online: boolean;
}) {
  const [newUrl, setNewUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  return (
    <Modal
      title={t(job.status === "completed" ? "details" : "transferProgress")}
      onClose={onClose}
      t={t}
    >
      <div className="detail-body">
        <div className="detail-title">
          <span className="file-icon large">
            <ArrowDownToLine size={26} />
          </span>
          <div>
            <h3 dir="auto">{job.filename}</h3>
            <span>{hostname(job.url)}</span>
          </div>
        </div>
        <TransferPanel
          job={job}
          settings={settings}
          queues={queues}
          t={t}
          refresh={refresh}
          online={online}
        />
        <dl className="detail-list">
          <div>
            <dt>{t("source")}</dt>
            <dd className="wrap-url" dir="ltr">
              {job.url}
            </dd>
          </div>
          <div>
            <dt>{t("location")}</dt>
            <dd dir="ltr">{job.directory}</dd>
          </div>
          <div>
            <dt>{t("size")}</dt>
            <dd dir="ltr">
              {bytes(job.downloaded)} / {bytes(job.total)}
            </dd>
          </div>
          <div>
            <dt>{t("created")}</dt>
            <dd>{new Date(job.created_at * 1000).toLocaleString()}</dd>
          </div>
          <div>
            <dt>{t("remaining")}</dt>
            <dd>{remaining(job)}</dd>
          </div>
          <div>
            <dt>{t("resumable")}</dt>
            <dd>
              {t(job.total === null ? "unknown" : job.resumable ? "yes" : "no")}
            </dd>
          </div>
          {job.start_at && (
            <div>
              <dt>{t("schedule")}</dt>
              <dd>{new Date(job.start_at * 1000).toLocaleString()}</dd>
            </div>
          )}
        </dl>
        {job.segments.length > 0 && (
          <div className="segment-section">
            <label>
              {t("segments")}{" "}
              <span>
                {job.segments.filter((s) => s.complete).length}/
                {job.segments.length}
              </span>
            </label>
            <div className="segment-grid">
              {job.segments.map((segment) => (
                <span
                  title={`${segment.index + 1}: ${bytes(segment.downloaded)}`}
                  key={segment.index}
                  className={
                    segment.complete
                      ? "done"
                      : segment.downloaded > 0
                        ? "partial"
                        : ""
                  }
                />
              ))}
            </div>
          </div>
        )}
        {job.error && (
          <p role="alert" className="form-error">
            {job.error}
          </p>
        )}
        <div className="hash-section">
          <label>
            {t("integrity")}
            {job.sha256 && (
              <button
                className="icon-button"
                aria-label={t("copy")}
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(job.sha256!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  })
                }
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </button>
            )}
          </label>
          <p className="hash" dir="ltr">
            {job.sha256 ?? t("hashPending")}
          </p>
        </div>
        {!["completed", "downloading", "pausing"].includes(job.status) && (
          <details className="advanced">
            <summary>
              <Link2 size={16} />
              {t("replaceLink")}
              <ChevronDown size={16} />
            </summary>
            <p className="field-hint">{t("replaceLinkText")}</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                try {
                  parseUrls(newUrl);
                  await api.replaceUrl(job.id, newUrl.trim());
                  setNewUrl("");
                  refresh();
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              <label htmlFor="replace-url">{t("newUrl")}</label>
              <input
                id="replace-url"
                dir="ltr"
                type="url"
                required
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
              />
              <button className="button secondary compact">
                {t("updateLink")}
              </button>
            </form>
          </details>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          {job.status === "completed" && (
            <>
              <button
                className="button secondary"
                onClick={() => run(() => api.openWith(job.id))}
              >
                {t("openWith")}
              </button>
              <button
                className="button primary"
                onClick={() => run(() => api.openFile(job.id))}
              >
                {t("openFile")}
              </button>
            </>
          )}
          <button className="button secondary" onClick={onClose}>
            {t("close")}
          </button>
          <button
            className="button primary"
            onClick={() => run(() => api.openFolder(job.id))}
          >
            <FolderOpen size={17} />
            {t("openFolder")}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
