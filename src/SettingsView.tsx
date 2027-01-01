import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Check,
  FolderOpen,
  LoaderCircle,
  Download as DownloadIcon,
  ListOrdered,
  Puzzle,
  Power,
  Palette,
} from "lucide-react";
import { isDesktop } from "./api";
import { chooseDirectory, ExtensionsView, Modal, type T } from "./components";
import { EndActionOptions } from "./EndActions";
import { QueueManager } from "./QueueManager";
import type { Download, Settings } from "./types";
const FORM = "rava-preferences";
type Tab = "downloads" | "queues" | "browser" | "completion" | "appearance";
const tabs = [
  { name: "downloads", label: "settingsDownloads", icon: DownloadIcon },
  { name: "queues", label: "settingsQueues", icon: ListOrdered },
  { name: "browser", label: "browser", icon: Puzzle },
  { name: "completion", label: "endActionTitle", icon: Power },
  { name: "appearance", label: "appearance", icon: Palette },
] as const;

function Panel({
  name,
  active,
  children,
}: {
  name: Tab;
  active: Tab;
  children: ReactNode;
}) {
  return (
    <section
      role="tabpanel"
      className="settings-tab-panel"
      id={"preferences-panel-" + name}
      aria-labelledby={"preferences-tab-" + name}
      data-preferences-tab={name}
      hidden={active !== name}
    >
      {children}
    </section>
  );
}

export function SettingsView({
  settings,
  t,
  onSave,
  onReset,
  queues,
  downloads,
  refresh,
  online,
  onSetupBrowser,
}: {
  settings: Settings;
  t: T;
  onSave: (settings: Settings) => Promise<void>;
  onReset: () => Promise<Settings>;
  queues: string[];
  downloads: Download[];
  refresh: () => void;
  online: boolean;
  onSetupBrowser: () => void;
}) {
  const [form, setForm] = useState(settings);
  const dirty = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("downloads");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  useEffect(() => {
    if (!dirty.current) setForm(settings);
  }, [settings]);
  function field<K extends keyof Settings>(key: K, value: Settings[K]) {
    dirty.current = true;
    setForm((previous) => ({ ...previous, [key]: value }));
  }
  function selectTab(name: Tab) {
    setTab(name);
    if (content.current) content.current.scrollTop = 0;
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (!isDesktop()) {
      setError(t("desktopRequired"));
      return;
    }
    const invalid = Array.from(e.currentTarget.elements).find(
      (el): el is HTMLInputElement | HTMLSelectElement =>
        (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) &&
        el.willValidate &&
        !el.validity.valid,
    );
    if (invalid) {
      const panel = invalid.closest<HTMLElement>("[data-preferences-tab]");
      if (panel) selectTab(panel.dataset.preferencesTab as Tab);
      requestAnimationFrame(() => {
        invalid.focus();
        invalid.reportValidity();
      });
      return;
    }
    setBusy(true);
    try {
      await onSave(form);
      dirty.current = false;
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="settings-page preferences-page">
      <header className="preferences-heading">
        <div className="page-eyebrow">RAVA / {t("settings")}</div>
        <h1>{t("settings")}</h1>
      </header>
      <nav
        className="preferences-tabs"
        role="tablist"
        aria-label={t("settingsTabs")}
      >
        {tabs.map(({ name, label, icon: Icon }, index) => (
          <button
            type="button"
            role="tab"
            key={name}
            id={"preferences-tab-" + name}
            aria-controls={"preferences-panel-" + name}
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => selectTab(name)}
            onKeyDown={(e) => {
              const step = settings.language === "fa" ? -1 : 1;
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? tabs.length - 1
                    : e.key === "ArrowRight"
                      ? (index + step + tabs.length) % tabs.length
                      : e.key === "ArrowLeft"
                        ? (index - step + tabs.length) % tabs.length
                        : -1;
              if (next >= 0) {
                e.preventDefault();
                selectTab(tabs[next].name);
                const button =
                  e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]',
                  )[next];
                button?.focus();
                button?.scrollIntoView({ block: "nearest", inline: "nearest" });
              }
            }}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{t(label)}</span>
          </button>
        ))}
      </nav>
      <form id={FORM} noValidate onSubmit={save} />
      <div className="preferences-content" ref={content}>
        <fieldset className="preferences-fields" disabled={busy}>
          <Panel name="downloads" active={tab}>
            <div className="preferences-grid">
              <div>
                <section className="settings-section">
                  <h2>{t("general")}</h2>
                  <label htmlFor="settings-directory">{t("destination")}</label>
                  <div className="input-action">
                    <FolderOpen size={18} />
                    <input
                      form={FORM}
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
                      form={FORM}
                      type="checkbox"
                      checked={form.categorize}
                      onChange={(e) => field("categorize", e.target.checked)}
                    />
                    {t("categorize")}
                  </label>
                  <label htmlFor="naming-mode">{t("namingMode")}</label>
                  <select
                    form={FORM}
                    id="naming-mode"
                    value={form.naming_mode || "smart"}
                    onChange={(e) =>
                      field(
                        "naming_mode",
                        e.target.value as Settings["naming_mode"],
                      )
                    }
                  >
                    <option value="smart">{t("namingSmart")}</option>
                    <option value="original">{t("namingOriginal")}</option>
                    <option value="page_title">{t("namingPageTitle")}</option>
                  </select>
                  <p className="field-hint">{t("namingHint")}</p>
                </section>
              </div>
              <div>
                <section className="settings-section">
                  <h2>{t("transfers")}</h2>
                  <div className="form-grid">
                    <div>
                      <label htmlFor="max-downloads">{t("maxDownloads")}</label>
                      <input
                        form={FORM}
                        id="max-downloads"
                        type="number"
                        min="1"
                        max="16"
                        required
                        value={form.max_downloads}
                        onChange={(e) =>
                          field("max_downloads", Number(e.target.value))
                        }
                      />
                    </div>
                    <div>
                      <label htmlFor="connections">{t("connections")}</label>
                      <input
                        form={FORM}
                        id="connections"
                        type="number"
                        min="1"
                        max="16"
                        required
                        value={form.connections}
                        onChange={(e) =>
                          field("connections", Number(e.target.value))
                        }
                      />
                    </div>
                  </div>
                  <label htmlFor="speed-limit">{t("speedLimit")}</label>
                  <input
                    form={FORM}
                    id="speed-limit"
                    type="number"
                    min="0"
                    max="1000000000"
                    required
                    value={form.speed_limit_kib}
                    onChange={(e) =>
                      field("speed_limit_kib", Number(e.target.value))
                    }
                  />
                  <p className="field-hint">{t("unlimited")}</p>
                </section>
                <section className="settings-section">
                  {" "}
                  <h2>{t("progressWindowSettings")}</h2>
                  <label className="checkbox-row">
                    <input
                      form={FORM}
                      type="checkbox"
                      checked={form.progress_auto_open !== false}
                      onChange={(e) =>
                        field("progress_auto_open", e.target.checked)
                      }
                    />
                    {t("autoProgressWindow")}
                  </label>
                  <label className="checkbox-row">
                    <input
                      form={FORM}
                      type="checkbox"
                      checked={Boolean(form.progress_always_on_top)}
                      onChange={(e) =>
                        field("progress_always_on_top", e.target.checked)
                      }
                    />
                    {t("defaultAlwaysOnTop")}
                  </label>
                </section>
              </div>
              <div className="preferences-wide">
                <details className="settings-section settings-advanced">
                  <summary>{t("connectionSettings")}</summary>
                  <label htmlFor="proxy">{t("proxy")}</label>
                  <input
                    form={FORM}
                    id="proxy"
                    dir="ltr"
                    value={form.proxy ?? ""}
                    placeholder="socks5://127.0.0.1:1080"
                    onChange={(e) => field("proxy", e.target.value || null)}
                  />
                  <p className="field-hint">{t("proxyHint")}</p>
                </details>
              </div>
            </div>
          </Panel>
          <Panel name="queues" active={tab}>
            <section className="settings-section queue-defaults">
              <h2>{t("queueDefaults")}</h2>{" "}
              <label htmlFor="default-queue">{t("defaultQueue")}</label>
              <select
                form={FORM}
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
                  form={FORM}
                  type="checkbox"
                  checked={form.remember_last_queue !== false}
                  onChange={(e) =>
                    field("remember_last_queue", e.target.checked)
                  }
                />
                {t("rememberLastQueue")}
              </label>
            </section>
            <p className="field-hint preferences-immediate">
              {t("queueChangesImmediate")}
            </p>
            <QueueManager
              embedded
              queues={queues}
              downloads={downloads}
              settings={settings}
              t={t}
              refresh={refresh}
              online={online}
            />
          </Panel>
          <Panel name="browser" active={tab}>
            <ExtensionsView compact t={t} onSetup={onSetupBrowser} />
          </Panel>
          <Panel name="completion" active={tab}>
            <div className="preferences-grid">
              <section className="settings-section">
                <h2>{t("endActionTitle")}</h2>
                <label htmlFor="default-end-action">{t("afterDownload")}</label>
                <select
                  form={FORM}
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
                  form={FORM}
                  id="end-action-delay"
                  type="number"
                  min="15"
                  max="3600"
                  required
                  value={form.end_action_delay ?? 60}
                  onChange={(e) =>
                    field("end_action_delay", Number(e.target.value))
                  }
                />
                <p className="field-hint">{t("endActionHint")}</p>
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => selectTab("queues")}
                >
                  {t("manageQueues")}
                </button>
              </section>
              <section className="settings-section">
                <h2>{t("notifications")}</h2>{" "}
                <label className="checkbox-row">
                  <input
                    form={FORM}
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
            </div>
          </Panel>
          <Panel name="appearance" active={tab}>
            <section className="settings-section">
              <h2>{t("appearance")}</h2>
              <div className="form-grid">
                <div>
                  <label htmlFor="language">{t("language")}</label>
                  <select
                    form={FORM}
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
                    form={FORM}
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
          </Panel>
        </fieldset>
      </div>
      <footer className="preferences-footer">
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="preferences-footer-row">
          <span
            className={dirty.current ? "preferences-dirty" : "field-hint"}
            role="status"
          >
            {dirty.current ? t("settingsUnsaved") : t("settingsNoChanges")}
          </span>
          <div className="preferences-footer-actions">
            <button
              className="button secondary compact"
              type="button"
              disabled={busy || !isDesktop()}
              onClick={() => setResetOpen(true)}
            >
              {t("resetPreferences")}
            </button>
            <button
              form={FORM}
              className="button primary compact"
              disabled={busy || !dirty.current}
            >
              {busy ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Check size={16} />
              )}{" "}
              {t("save")}
            </button>
          </div>
        </div>
      </footer>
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
