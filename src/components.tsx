import { EndActionOptions } from "./EndActions";
import {
  useEffect,
  useMemo,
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
import { parseDownloadText, type LinkSeparator } from "./text-import";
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
  const [separator, setSeparator] = useState<LinkSeparator>("newline");
  const [customSeparator, setCustomSeparator] = useState("");
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => {
    try {
      return {
        value: parseDownloadText(urls, separator, customSeparator),
        error: "",
      };
    } catch (e) {
      return { value: null, error: t((e as Error).message as TranslationKey) };
    }
  }, [urls, separator, customSeparator, t]);
  function updateText(value: string) {
    setUrls(value);
    setSkipInvalid(false);
    setError("");
  }
  return (
    <Modal
      title={t("newDownload")}
      onClose={() => {
        if (!busy) onClose();
      }}
      t={t}
    >
      <form
        className="dialog-form"
        onSubmit={async (event: FormEvent) => {
          event.preventDefault();
          setError("");
          if (!isDesktop()) {
            setError(t("desktopRequired"));
            return;
          }
          if (parsed.error || !parsed.value?.urls.length) {
            setError(parsed.error || t("emptyUrls"));
            return;
          }
          if (parsed.value.invalid.length && !skipInvalid) {
            setError(t("invalidImportHint"));
            return;
          }
          const values = parsed.value.urls;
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
            setSeparator("newline");
            setSkipInvalid(false);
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
            disabled={busy}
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
          onChange={(e) => updateText(e.target.value)}
          disabled={busy}
          placeholder="https://example.com/file.zip"
          rows={4}
          maxLength={1024 * 1024}
          required
        />
        <p className="field-hint">{t("urlHint")}</p>
        <div className="form-grid import-options">
          <div>
            <label htmlFor="link-separator">{t("linkSeparator")}</label>
            <select
              id="link-separator"
              disabled={busy}
              value={separator}
              onChange={(e) => {
                setSeparator(e.target.value as LinkSeparator);
                setSkipInvalid(false);
                setError("");
              }}
            >
              <option value="newline">{t("separatorNewline")}</option>
              <option value="whitespace">{t("separatorWhitespace")}</option>
              <option value="comma">{t("separatorComma")}</option>
              <option value="semicolon">{t("separatorSemicolon")}</option>
              <option value="custom">{t("separatorCustom")}</option>
              <option value="text">{t("extractTextLinks")}</option>
            </select>
          </div>
          {separator === "custom" && (
            <div>
              <label htmlFor="custom-separator">{t("customSeparator")}</label>
              <input
                id="custom-separator"
                dir="ltr"
                maxLength={32}
                required
                value={customSeparator}
                disabled={busy}
                onChange={(e) => {
                  setCustomSeparator(e.target.value);
                  setSkipInvalid(false);
                  setError("");
                }}
              />
            </div>
          )}
        </div>
        <p className="field-hint">
          {t(separator === "text" ? "extractTextHint" : "separatorHint")}
        </p>
        {urls.trim() && parsed.value && (
          <section
            className="text-import-preview"
            aria-label={t("importPreview")}
          >
            <p className="import-summary" role="status">
              <span>
                {parsed.value.urls.length} {t("validLinks")}
              </span>
              <span>
                {parsed.value.duplicates} {t("duplicateLinks")}
              </span>
              <span>
                {parsed.value.invalid.length} {t("invalidLinks")}
              </span>
            </p>
            {parsed.value.urls.length > 0 && (
              <details>
                <summary>{t("importPreview")}</summary>
                <ol className="import-link-list" dir="ltr">
                  {parsed.value.urls.map((url) => (
                    <li key={url}>
                      <code>{url}</code>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {parsed.value.invalid.length > 0 && (
              <>
                <details className="import-invalid">
                  <summary>{t("invalidImportHint")}</summary>
                  <ul className="import-link-list" dir="ltr">
                    {parsed.value.invalid.slice(0, 10).map((value, i) => (
                      <li key={i}>
                        <code>
                          {value.length > 200
                            ? value.slice(0, 200) + "…"
                            : value}
                        </code>
                      </li>
                    ))}
                  </ul>
                </details>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={skipInvalid}
                    onChange={(e) => setSkipInvalid(e.target.checked)}
                  />
                  {t("importOnlyValid")}
                </label>
              </>
            )}
          </section>
        )}
        <input
          type="file"
          ref={inputRef}
          hidden
          accept=".txt,text/plain"
          aria-label={t("import")}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              setBusy(true);
              try {
                if (file.size > 1024 * 1024) {
                  updateText("");
                  setError(t("importTooLarge"));
                } else updateText(await file.text());
              } catch {
                setError(t("importReadError"));
              } finally {
                setBusy(false);
              }
            }
            e.target.value = "";
          }}
        />
        <p className="info-note">
          {t("newDownload") === "New download"
            ? "Review the filename, folder, queue and transfer options before starting."
            : "پیش از شروع، نام فایل، مسیر، صف و تنظیمات دریافت را بررسی می‌کنید."}
        </p>
        {(error || (urls.trim() && parsed.error)) && (
          <div role="alert" className="form-error">
            {error || parsed.error}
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
          <button
            className="button primary"
            disabled={
              busy ||
              Boolean(parsed.error) ||
              (Boolean(urls.trim()) &&
                (!parsed.value?.urls.length ||
                  (Boolean(parsed.value.invalid.length) && !skipInvalid)))
            }
          >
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
          <label htmlFor="naming-mode">{t("namingMode")}</label>
          <select
            id="naming-mode"
            value={form.naming_mode || "smart"}
            onChange={(e) =>
              field("naming_mode", e.target.value as Settings["naming_mode"])
            }
          >
            <option value="smart">{t("namingSmart")}</option>
            <option value="original">{t("namingOriginal")}</option>
            <option value="page_title">{t("namingPageTitle")}</option>
          </select>
          <p className="field-hint">{t("namingHint")}</p>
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
          <h2>{t("endActionTitle")}</h2>
          <label htmlFor="default-end-action">{t("afterDownload")}</label>
          <select
            id="default-end-action"
            value={form.download_end_action || "none"}
            onChange={(e) =>
              field(
                "download_end_action",
                e.target.value as Settings["download_end_action"],
              )
            }
          >
            <EndActionOptions t={t} />
          </select>
          <label htmlFor="end-action-delay">{t("endActionDelay")}</label>
          <input
            id="end-action-delay"
            type="number"
            min="15"
            max="3600"
            required
            value={form.end_action_delay ?? 60}
            onChange={(e) => field("end_action_delay", Number(e.target.value))}
          />
          <p className="field-hint">{t("endActionHint")}</p>
          <button
            type="button"
            className="button secondary compact"
            onClick={onManageQueues}
          >
            {t("manageQueues")}
          </button>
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
          <h2>{t("progressWindowSettings")}</h2>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.progress_auto_open !== false}
              onChange={(e) => field("progress_auto_open", e.target.checked)}
            />
            {t("autoProgressWindow")}
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(form.progress_always_on_top)}
              onChange={(e) =>
                field("progress_always_on_top", e.target.checked)
              }
            />
            {t("defaultAlwaysOnTop")}
          </label>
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
  standalone = false,
  detailsOnly = false,
}: {
  job: Download;
  t: T;
  onClose: () => void;
  run: (task: () => Promise<unknown>) => void;
  refresh: () => void;
  settings: Settings;
  queues: string[];
  online: boolean;
  standalone?: boolean;
  detailsOnly?: boolean;
}) {
  const [newUrl, setNewUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const content = (
    <div className="detail-body">
      {!detailsOnly && (
        <>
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
        </>
      )}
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
          <dd>
            {new Date(job.created_at * 1000).toLocaleString(settings.language)}
          </dd>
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
            <dd>
              {new Date(job.start_at * 1000).toLocaleString(settings.language)}
            </dd>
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
      {!detailsOnly && (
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
      )}
    </div>
  );
  return standalone ? (
    content
  ) : (
    <Modal
      title={t(job.status === "completed" ? "details" : "transferProgress")}
      onClose={onClose}
      t={t}
    >
      {content}
    </Modal>
  );
}
