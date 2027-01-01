import { EndActionBanner } from "./EndActions";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download as DownloadIcon,
  File,
  FileImage,
  FileText,
  FolderDown,
  FolderOpen,
  Github,
  Heart,
  Info,
  LayoutGrid,
  ListOrdered,
  LoaderCircle,
  Music2,
  Pause,
  Play,
  Plus,
  Puzzle,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Video,
  X,
} from "lucide-react";
import {
  AboutView,
  AddDialog,
  DetailDialog,
  ExtensionsView,
  Modal,
} from "./components";
import { api, isDesktop } from "./api";
import { Updater } from "./Updater";
import { DownloadPreview } from "./DownloadPreview";
import { ExtensionSetup } from "./ExtensionSetup";
import { CompletionDialog, MoveDialog } from "./DownloadDialogs";
import { QueueManager } from "./QueueManager";
import { SettingsView } from "./SettingsView";
import { translator, type TranslationKey } from "./i18n";
import type { Intake, Settings, Snapshot, Status } from "./types";
import { bytes, hostname, percent, remaining } from "./utils";

type View =
  | "all"
  | "active"
  | "completed"
  | "scheduled"
  | "paused"
  | "failed"
  | "queues"
  | "settings"
  | "extensions"
  | "about";
type Icon = ComponentType<{ size?: number; className?: string }>;
const icons: Record<string, Icon> = {
  Video,
  Audio: Music2,
  Archives: Archive,
  Applications: LayoutGrid,
  Documents: FileText,
  Images: FileImage,
  Other: File,
};
const initialSettings: Settings = {
  download_dir: "",
  max_downloads: 3,
  connections: 8,
  speed_limit_kib: 0,
  proxy: null,
  categorize: true,
  theme: "system",
  language: "en",
};

export default function App() {
  const [data, setData] = useState<Snapshot>({
    downloads: [],
    settings: initialSettings,
    version: "0.6.0",
  });
  const [view, setView] = useState<View>("all");
  const [extensionSetup, setExtensionSetup] = useState(false);
  const setupDone = useCallback(() => setExtensionSetup(false), []);
  const [category, setCategory] = useState<string | null>(null);
  const [queue, setQueue] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [connection, setConnection] = useState<
    "loading" | "online" | "offline"
  >(isDesktop() ? "loading" : "offline");
  const [connectionError, setConnectionError] = useState("");
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const [activity, setActivity] = useState<number[]>(Array(60).fill(0));
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [localLanguage, setLocalLanguage] = useState<"en" | "fa">(() =>
    localStorage.getItem("rava-language") === "fa" ? "fa" : "en",
  );
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [clearIds, setClearIds] = useState<string[] | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [sort, setSort] = useState("newest");
  const [review, setReview] = useState<Intake | null>(null);
  const [completionId, setCompletionId] = useState<string | null>(null);
  const dismissedCompletions = useRef(new Set<string>());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const dismissedIntakes = useRef(new Set<string>());
  const latestSpeed = useRef(0);
  const t = useMemo(() => translator(localLanguage), [localLanguage]);
  const desktop = isDesktop();
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);
  const closeAdd = useCallback(() => setAddOpen(false), []);
  const reviewDone = useCallback(() => {
    if (review) dismissedIntakes.current.add(`${review.id}:${review.state}`);
    setReview(null);
    refresh();
  }, [review, refresh]);
  const completionDone = useCallback(() => {
    if (completionId) dismissedCompletions.current.add(completionId);
    setCompletionId(null);
    refresh();
  }, [completionId, refresh]);
  useEffect(() => {
    const timer = setInterval(() => {
      const pending = data.pending || [];
      if (review && !pending.some((p) => p.id === review.id)) {
        setReview(null);
        return;
      }
      if (completionId) {
        if (!data.downloads.some((job) => job.id === completionId))
          setCompletionId(null);
        return;
      }
      if (
        !review &&
        !document.querySelector(".modal-backdrop") &&
        !document.activeElement?.matches(
          "input,textarea,select,[contenteditable]",
        )
      ) {
        const next = pending.find(
          (p) => !dismissedIntakes.current.has(`${p.id}:${p.state}`),
        );
        if (next) {
          setReview(next);
          return;
        }
        if (
          data.settings.show_completion_dialogs !== false &&
          view !== "settings"
        ) {
          const id = (data.completions || []).find(
            (id) =>
              !dismissedCompletions.current.has(id) &&
              data.downloads.some(
                (job) => job.id === id && job.status === "completed",
              ),
          );
          if (id) setCompletionId(id);
        }
      }
    }, 250);
    return () => clearInterval(timer);
  }, [
    data.pending,
    data.completions,
    data.downloads,
    data.settings.show_completion_dialogs,
    review,
    completionId,
    view,
  ]);
  useEffect(() => {
    setSelectedIds((previous) => {
      const next = new Set(
        [...previous].filter((id) =>
          data.downloads.some((job) => job.id === id),
        ),
      );
      return next.size === previous.size ? previous : next;
    });
  }, [data.downloads]);
  const closeDetail = useCallback(() => setDetailId(null), []);
  const closeConfirm = useCallback(() => setConfirmId(null), []);
  const closeClear = useCallback(() => {
    if (!batchBusy) setClearIds(null);
  }, [batchBusy]);

  useEffect(() => {
    if (!desktop) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const snapshot = await api.snapshot();
        if (stopped) return;
        setData(snapshot);
        setConnection("online");
        setConnectionError("");
        setLocalLanguage(snapshot.settings.language);
        latestSpeed.current = snapshot.downloads.reduce(
          (sum, job) => sum + job.speed,
          0,
        );
      } catch (error) {
        if (!stopped) {
          setConnection("offline");
          setConnectionError(String(error));
        }
      }
      if (!stopped) timer = setTimeout(poll, 750);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [desktop, refreshKey]);

  useEffect(() => {
    const timer = setInterval(
      () =>
        setActivity((previous) => [...previous.slice(1), latestSpeed.current]),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    document.documentElement.lang = localLanguage;
    document.documentElement.dir = localLanguage === "fa" ? "rtl" : "ltr";
    document.documentElement.dataset.theme = data.settings.theme;
    localStorage.setItem("rava-language", localLanguage);
  }, [localLanguage, data.settings.theme]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.error ? 9000 : 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const run = useCallback(
    async (task: () => Promise<unknown>) => {
      try {
        await task();
        refresh();
      } catch (error) {
        setNotice({ text: String(error), error: true });
      }
    },
    [refresh],
  );
  function notify(text: string) {
    setNotice({ text, error: false });
  }
  const control = async (id: string, action: "pause" | "resume" | "remove") => {
    setBusyIds((previous) => new Set(previous).add(id));
    await run(() => api.control(id, action));
    setBusyIds((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  };
  const batch = async (task: () => Promise<unknown>, message: string) => {
    setBatchBusy(true);
    try {
      await run(async () => {
        await task();
        notify(message);
      });
    } finally {
      setBatchBusy(false);
    }
  };
  function navigate(next: View) {
    setView(next);
    setCategory(null);
    setQueue(null);
    setSearch("");
  }
  const downloads = data.downloads;
  const active = downloads.filter((job) => job.status === "downloading");
  const speed = active.reduce((sum, job) => sum + job.speed, 0);
  const totalDownloaded = downloads.reduce(
    (sum, job) => sum + job.downloaded,
    0,
  );
  const queueNames = [
    ...new Set([
      "Main queue",
      ...(data.queues || []),
      ...(data.settings.saved_queues || []),
      ...downloads.map((d) => d.queue),
    ]),
  ];
  const visible = downloads
    .filter((job) => {
      const stateMatch =
        view === "all" ||
        (view === "active" &&
          ["downloading", "queued", "pausing"].includes(job.status)) ||
        job.status === view;
      return (
        stateMatch &&
        (!category || job.category === category) &&
        (!queue || job.queue === queue) &&
        `${job.filename} ${hostname(job.url)}`
          .toLowerCase()
          .includes(search.toLowerCase())
      );
    })
    .sort((a, b) =>
      sort === "name"
        ? a.filename.localeCompare(b.filename, localLanguage)
        : sort === "largest"
          ? (b.total || 0) - (a.total || 0)
          : sort === "oldest"
            ? a.created_at - b.created_at
            : b.created_at - a.created_at,
    );
  const pausedQueues = data.settings.paused_queues || [];
  const allHeld = data.settings.downloads_paused === true;
  const queueHeld = queue !== null && pausedQueues.includes(queue);
  const selectedPlan = queue
    ? data.settings.queue_options?.[queue]?.schedule
    : undefined;
  const completedInScope = downloads.filter(
    (j) => j.status === "completed" && (!queue || j.queue === queue),
  );
  const failedInScope = downloads.filter(
    (j) => j.status === "failed" && (!queue || j.queue === queue),
  );
  const mutationsDisabled = connection !== "online" || batchBusy;
  const detail = downloads.find((job) => job.id === detailId);
  const isList = !["settings", "extensions", "about", "queues"].includes(view);
  const completion = downloads.find((job) => job.id === completionId);
  const allVisibleSelected =
    visible.length > 0 && visible.every((job) => selectedIds.has(job.id));
  const someVisibleSelected = visible.some((job) => selectedIds.has(job.id));
  const heading = category
    ? t(category as TranslationKey)
    : queue
      ? queue === "Main queue"
        ? t("mainQueue")
        : queue
      : t(view as TranslationKey);
  const maxActivity = Math.max(1024, ...activity);
  const chartPoints = activity
    .map((value, i) => `${(i * 1000) / 59},${64 - (value / maxActivity) * 54}`)
    .join(" ");
  const counts: Partial<Record<View, number>> = {
    all: downloads.length,
    active: downloads.filter((j) =>
      ["downloading", "queued", "pausing"].includes(j.status),
    ).length,
    completed: downloads.filter((j) => j.status === "completed").length,
    scheduled: downloads.filter((j) => j.status === "scheduled").length,
    paused: downloads.filter((j) => j.status === "paused").length,
    failed: downloads.filter((j) => j.status === "failed").length,
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => navigate("all")}
          aria-label="Rava"
        >
          <img src="/rava.svg" alt="" width="37" height="37" />
          <span>
            rava<span>{t("app")}</span>
          </span>
        </button>
        <div className="sidebar-content">
          <div className="nav-label">{t("workspace")}</div>
          <nav aria-label={t("workspace")}>
            {(
              [
                ["all", FolderDown],
                ["active", ArrowDownToLine],
                ["completed", Check],
                ["scheduled", Clock3],
                ["paused", Pause],
                ["failed", CircleAlert],
              ] as [View, Icon][]
            ).map(([item, ItemIcon]) => (
              <button
                key={item}
                title={t(item as TranslationKey)}
                className={`nav-item ${view === item && !category && !queue ? "selected" : ""}`}
                onClick={() => navigate(item)}
              >
                <ItemIcon size={18} />
                <span>{t(item as TranslationKey)}</span>
                <span className="nav-count">{counts[item]}</span>
              </button>
            ))}
          </nav>
          <div className="nav-label library-label">{t("library")}</div>
          <nav aria-label={t("library")}>
            {[
              "Video",
              "Audio",
              "Documents",
              "Applications",
              "Archives",
              "Images",
              "Other",
            ].map((name) => {
              const ItemIcon = icons[name];
              return (
                <button
                  key={name}
                  title={t(name as TranslationKey)}
                  className={`nav-item ${category === name ? "selected" : ""}`}
                  onClick={() => {
                    setView("all");
                    setCategory(name);
                    setQueue(null);
                  }}
                >
                  <ItemIcon size={17} />
                  <span>{t(name as TranslationKey)}</span>
                  <span className="nav-count subtle">
                    {downloads.filter((j) => j.category === name).length || ""}
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="nav-label queue-label">{t("queues")}</div>
          <nav aria-label={t("queues")}>
            <button
              className={`nav-item ${view === "queues" ? "selected" : ""}`}
              onClick={() => navigate("queues")}
              title={t("manageQueues")}
              aria-label={t("manageQueues")}
            >
              <Settings2 size={17} />
              <span>{t("manageQueues")}</span>
            </button>
            {queueNames.map((name) => (
              <button
                title={name === "Main queue" ? t("mainQueue") : name}
                aria-label={name === "Main queue" ? t("mainQueue") : name}
                key={name}
                className={`nav-item ${queue === name ? "selected" : ""}`}
                onClick={() => {
                  setView("all");
                  setQueue(name);
                  setCategory(null);
                }}
              >
                <ListOrdered size={17} />
                <span>{name === "Main queue" ? t("mainQueue") : name}</span>
                <span
                  className={`queue-dot ${pausedQueues.includes(name) || allHeld ? "held" : ""}`}
                  aria-label={t(
                    pausedQueues.includes(name) || allHeld
                      ? "paused"
                      : "queueReady",
                  )}
                />
              </button>
            ))}
          </nav>
        </div>
        <div className="sidebar-bottom">
          <Updater language={localLanguage} />
          <nav>
            {(
              [
                ["extensions", Puzzle],
                ["settings", Settings2],
                ["about", Info],
              ] as [View, Icon][]
            ).map(([item, ItemIcon]) => (
              <button
                key={item}
                title={t(item as TranslationKey)}
                className={`nav-item ${view === item ? "selected" : ""}`}
                onClick={() => navigate(item)}
              >
                <ItemIcon size={18} />
                <span>{t(item as TranslationKey)}</span>
                {item === "extensions" && (
                  <ArrowUpRight size={13} className="nav-arrow" />
                )}
              </button>
            ))}
          </nav>
          <button
            className="support-button"
            title={t("donate")}
            onClick={() => void run(() => api.external("donate"))}
          >
            <Heart size={16} />
            <span>{t("donate")}</span>
            <ArrowUpRight size={14} />
          </button>
          <div className="sidebar-footer">
            <span>
              Rava <span className="mono">{data.version}</span>
            </span>
            <button
              aria-label={
                localLanguage === "en"
                  ? "تغییر زبان به فارسی"
                  : "Switch to English"
              }
              onClick={() => {
                const language = localLanguage === "en" ? "fa" : "en";
                if (desktop)
                  void run(() =>
                    api.saveSettings({ ...data.settings, language }),
                  );
                else setLocalLanguage(language);
              }}
            >
              {localLanguage === "en" ? "فارسی" : "EN"}
            </button>
          </div>
        </div>
      </aside>
      <main className="main-workspace">
        <EndActionBanner notice={data?.end_action} t={t} />
        <header className="topbar">
          <div className="breadcrumb">
            <span>{t("workspace")}</span>
            <ChevronRight size={13} />
            <strong>
              {isList ? t("downloads") : t(view as TranslationKey)}
            </strong>
          </div>
          <div
            className={`engine-indicator ${connection === "online" ? "connected" : ""}`}
          >
            <span className={connection === "loading" ? "pulse" : ""} />
            {desktop
              ? t(
                  connection === "online"
                    ? "online"
                    : connection === "loading"
                      ? "connecting"
                      : "offline",
                )
              : t("preview")}
          </div>
        </header>
        {!desktop && (
          <div className="preview-note">
            <Info size={16} />
            <span>{t("previewText")}</span>
          </div>
        )}
        {desktop && connection === "offline" && (
          <div className="connection-error" role="alert">
            <CircleAlert size={18} />
            <span>
              {t("offline")}
              {connectionError && <small>{connectionError}</small>}
            </span>
            <button onClick={refresh}>{t("retry")}</button>
          </div>
        )}
        {isList ? (
          <div className="downloads-page">
            <div className="page-header">
              <div>
                <div className="page-eyebrow">
                  RAVA / {queue ? t("queues") : t("workspace")}
                </div>
                <h1>
                  {heading}
                  <span className="heading-count">{visible.length}</span>
                </h1>
                <p className="page-subtitle">{t("subtitle")}</p>
              </div>
              <button
                className="button primary"
                onClick={() => setAddOpen(true)}
              >
                <Plus size={19} />
                <span>{t("newDownload")}</span>
              </button>
            </div>
            <section className="stats-strip" aria-label={t("network")}>
              <div>
                <span className="stat-icon">
                  <Activity size={19} />
                </span>
                <span>
                  <span className="stat-label">{t("transferSpeed")}</span>
                  <strong dir="ltr">
                    {bytes(speed)}
                    <small>/s</small>
                  </strong>
                </span>
                <svg
                  className="mini-chart"
                  viewBox="0 0 1000 80"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <polyline
                    points={chartPoints}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div>
                <span className="stat-icon blue">
                  <ArrowDownToLine size={19} />
                </span>
                <span>
                  <span className="stat-label">{t("activeTransfers")}</span>
                  <strong>
                    {active.length}
                    <small>/ {data.settings.max_downloads}</small>
                  </strong>
                </span>
              </div>
              <div>
                <span className="stat-icon sand">
                  <Archive size={19} />
                </span>
                <span>
                  <span className="stat-label">{t("downloaded")}</span>
                  <strong dir="ltr">{bytes(totalDownloaded)}</strong>
                </span>
              </div>
            </section>
            <section className="download-panel" aria-label={heading}>
              <div
                className="transfer-controls"
                role="group"
                aria-label={t("actions")}
              >
                <button
                  className="compact-action"
                  disabled={mutationsDisabled || allHeld}
                  onClick={() =>
                    void batch(() => api.controlQueue(null, true), t("allHeld"))
                  }
                >
                  <Pause size={15} />
                  {t("pauseAll")}
                </button>
                <button
                  className="compact-action"
                  disabled={
                    mutationsDisabled ||
                    downloads.some((j) => j.status === "pausing") ||
                    !(
                      allHeld ||
                      pausedQueues.length ||
                      downloads.some((j) => j.status === "paused")
                    )
                  }
                  onClick={() =>
                    void batch(
                      () => api.controlQueue(null, false),
                      t("batchResumeDone"),
                    )
                  }
                >
                  <Play size={15} />
                  {t("resumeAll")}
                </button>
                <select
                  className="queue-picker"
                  aria-label={t("queueFilter")}
                  value={queue || ""}
                  onChange={(event) => {
                    setQueue(event.target.value || null);
                    setView("all");
                    setCategory(null);
                  }}
                >
                  <option value="">{t("allQueues")}</option>
                  {queueNames.map((name) => (
                    <option key={name} value={name}>
                      {name === "Main queue" ? t("mainQueue") : name}
                    </option>
                  ))}
                </select>
                {queue && (
                  <button
                    className="compact-action"
                    disabled={mutationsDisabled}
                    onClick={() =>
                      void batch(() => api.startQueue(queue), t("queueStarted"))
                    }
                  >
                    <Play size={15} />
                    {t("startSelectedQueue")}
                  </button>
                )}
                {queue && (
                  <button
                    className={`compact-action ${queueHeld ? "held" : ""}`}
                    disabled={
                      mutationsDisabled ||
                      (queueHeld &&
                        downloads.some(
                          (j) => j.queue === queue && j.status === "pausing",
                        ))
                    }
                    onClick={() =>
                      void batch(
                        () => api.controlQueue(queue, !queueHeld),
                        t(queueHeld ? "batchResumeDone" : "batchPauseDone"),
                      )
                    }
                  >
                    {queueHeld ? <Play size={15} /> : <Pause size={15} />}
                    {t(queueHeld ? "resumeQueue" : "pauseQueue")}
                  </button>
                )}
                <span className="control-spacer" />
                <button
                  className="compact-action"
                  disabled={mutationsDisabled || !failedInScope.length}
                  onClick={() =>
                    void batch(() => api.retryFailed(queue), t("retriedFailed"))
                  }
                >
                  <RotateCcw size={15} />
                  {t("retryFailed")}
                </button>
                <button
                  className="compact-action danger-hover"
                  disabled={mutationsDisabled || !completedInScope.length}
                  onClick={() => setClearIds(completedInScope.map((j) => j.id))}
                >
                  <Trash2 size={15} />
                  {t("clearCompleted")}
                  <span className="action-count">
                    {completedInScope.length}
                  </span>
                </button>
              </div>
              {(allHeld || queueHeld) && (
                <div className="queue-hold-notice" role="status">
                  <Pause size={14} />
                  {t(allHeld ? "allHeld" : "queueHeld")}
                </div>
              )}
              {selectedPlan?.enabled && (
                <div className="queue-hold-notice" role="status">
                  {t(
                    selectedPlan.finished
                      ? "queueScheduleFinished"
                      : selectedPlan.started
                        ? "queueScheduleRunning"
                        : "queueNextStart",
                  )}{" "}
                  ·{" "}
                  {new Date(selectedPlan.start_at * 1000).toLocaleString(
                    data.settings.language,
                  )}
                  {selectedPlan.stop_at
                    ? ` · ${t("queueStopTime")}: ${new Date(selectedPlan.stop_at * 1000).toLocaleString(data.settings.language)}`
                    : ""}
                </div>
              )}
              <div className="list-toolbar">
                <div className="list-tabs">
                  {(["all", "active", "completed"] as View[]).map((item) => (
                    <button
                      key={item}
                      className={
                        view === item && !category && !queue ? "current" : ""
                      }
                      onClick={() => navigate(item)}
                    >
                      {t(item as TranslationKey)}
                      <span>{counts[item]}</span>
                    </button>
                  ))}
                </div>
                <div className="list-tools">
                  <div className="search-box">
                    <Search size={16} />
                    <input
                      aria-label={t("search")}
                      placeholder={t("search")}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    {search && (
                      <button
                        className="icon-button"
                        onClick={() => setSearch("")}
                        aria-label={t("clearSearch")}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <select
                    className="sort-select"
                    aria-label={t("sortDownloads")}
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="newest">{t("newestFirst")}</option>
                    <option value="oldest">{t("oldestFirst")}</option>
                    <option value="name">{t("filenameOrder")}</option>
                    <option value="largest">{t("largestFirst")}</option>
                  </select>
                </div>
              </div>
              <div className="table-scroll">
                {selectedIds.size > 0 && (
                  <div
                    className="selection-toolbar"
                    role="group"
                    aria-label={t("moveSelected")}
                  >
                    <span>
                      {selectedIds.size} {t("selectedDownloads")}
                    </span>
                    <button
                      className="compact-action"
                      disabled={mutationsDisabled}
                      onClick={() => setMoveIds([...selectedIds])}
                    >
                      {t("moveSelected")}
                    </button>
                    <button
                      className="compact-action"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      {t("clearSelection")}
                    </button>
                  </div>
                )}
                <table className="download-table">
                  <thead>
                    <tr>
                      <th scope="col">
                        <input
                          className="download-select"
                          type="checkbox"
                          aria-label={t("selectAllVisible")}
                          checked={allVisibleSelected}
                          disabled={!visible.length || mutationsDisabled}
                          ref={(node) => {
                            if (node)
                              node.indeterminate =
                                someVisibleSelected && !allVisibleSelected;
                          }}
                          onChange={(e) =>
                            setSelectedIds((previous) => {
                              const next = new Set(previous);
                              for (const job of visible) {
                                if (e.target.checked) next.add(job.id);
                                else next.delete(job.id);
                              }
                              return next;
                            })
                          }
                        />
                        {t("file")}
                        <ArrowDown size={12} />
                      </th>
                      <th scope="col">{t("size")}</th>
                      <th scope="col">{t("progress")}</th>
                      <th scope="col">{t("speed")}</th>
                      <th scope="col">
                        <span className="sr-only">{t("actions")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((job) => {
                      const FileIcon = icons[job.category] ?? File;
                      const inFlight = [
                        "downloading",
                        "queued",
                        "scheduled",
                      ].includes(job.status);
                      return (
                        <tr
                          key={job.id}
                          className={`download-row status-${job.status}`}
                        >
                          <td>
                            <div className="file-entry">
                              <input
                                className="download-select"
                                type="checkbox"
                                checked={selectedIds.has(job.id)}
                                disabled={mutationsDisabled}
                                aria-label={`${t("selectDownload")}: ${job.filename}`}
                                onChange={(e) =>
                                  setSelectedIds((previous) => {
                                    const next = new Set(previous);
                                    if (e.target.checked) next.add(job.id);
                                    else next.delete(job.id);
                                    return next;
                                  })
                                }
                              />
                              <button
                                className="file-cell"
                                onClick={() =>
                                  job.status !== "completed" && desktop
                                    ? run(() => api.openProgress(job.id))
                                    : setDetailId(job.id)
                                }
                              >
                                <span
                                  className={`file-icon type-${job.category.toLowerCase()}`}
                                >
                                  <FileIcon size={18} />
                                </span>
                                <span className="file-description">
                                  <strong dir="auto" title={job.filename}>
                                    {job.filename}
                                  </strong>
                                  <span>
                                    {hostname(job.url)}
                                    <span className="source-divider">·</span>
                                    {t(job.category as TranslationKey)}
                                  </span>
                                </span>
                              </button>
                            </div>
                          </td>
                          <td className="size-cell" dir="ltr">
                            {bytes(job.total)}
                            <small>{bytes(job.downloaded)}</small>
                          </td>
                          <td className="progress-cell">
                            <div className="progress-caption">
                              <span className={`status-label ${job.status}`}>
                                {job.status === "completed" && (
                                  <Check size={12} />
                                )}
                                {t(job.status as Status as TranslationKey)}
                              </span>
                              <span className="progress-value">
                                {Math.floor(percent(job))}%
                              </span>
                            </div>
                            <div
                              className="progress-track"
                              role="progressbar"
                              aria-label={`${job.filename}: ${t("progress")}`}
                              aria-valuenow={Math.floor(percent(job))}
                              aria-valuemin={0}
                              aria-valuemax={100}
                            >
                              <span style={{ width: `${percent(job)}%` }} />
                            </div>
                            {job.error && (
                              <span className="row-error" title={job.error}>
                                {job.error}
                              </span>
                            )}
                          </td>
                          <td className="speed-cell" dir="ltr">
                            {job.status === "downloading"
                              ? `${bytes(job.speed)}/s`
                              : "—"}
                            <small>
                              {job.status === "downloading"
                                ? remaining(job)
                                : ""}
                            </small>
                          </td>
                          <td>
                            <div className="row-actions">
                              {job.status === "completed" ? (
                                <button
                                  className="icon-button"
                                  title={t("openFolder")}
                                  aria-label={`${t("openFolder")}: ${job.filename}`}
                                  onClick={() =>
                                    void run(() => api.openFolder(job.id))
                                  }
                                >
                                  <FolderOpen size={17} />
                                </button>
                              ) : (
                                <button
                                  className="icon-button"
                                  title={t(inFlight ? "pause" : "resume")}
                                  aria-label={`${t(inFlight ? "pause" : "resume")}: ${job.filename}`}
                                  disabled={
                                    job.status === "pausing" ||
                                    busyIds.has(job.id) ||
                                    connection !== "online" ||
                                    batchBusy
                                  }
                                  onClick={() =>
                                    void control(
                                      job.id,
                                      inFlight ? "pause" : "resume",
                                    )
                                  }
                                >
                                  {job.status === "pausing" ? (
                                    <LoaderCircle className="spin" size={16} />
                                  ) : inFlight ? (
                                    <Pause size={17} />
                                  ) : (
                                    <Play size={17} />
                                  )}
                                </button>
                              )}
                              <button
                                className="icon-button danger-hover"
                                title={t("remove")}
                                aria-label={`${t("remove")}: ${job.filename}`}
                                disabled={
                                  ["downloading", "pausing"].includes(
                                    job.status,
                                  ) ||
                                  busyIds.has(job.id) ||
                                  connection !== "online" ||
                                  batchBusy
                                }
                                onClick={() => setConfirmId(job.id)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {connection === "loading" && (
                <div className="empty-state" aria-busy="true">
                  <LoaderCircle className="spin" size={28} />
                  <p>{t("connecting")}</p>
                </div>
              )}
              {visible.length === 0 && connection !== "loading" && (
                <div className="empty-state">
                  <div className="empty-art" aria-hidden="true">
                    <span className="empty-art-line" />
                    <div>
                      <DownloadIcon size={34} strokeWidth={1.5} />
                    </div>
                    <span className="empty-art-dot" />
                  </div>
                  <h2>
                    {t(downloads.length === 0 ? "noDownloads" : "noResults")}
                  </h2>
                  <p>
                    {t(
                      downloads.length === 0
                        ? "noDownloadsText"
                        : "noResultsText",
                    )}
                  </p>
                  <button
                    className="button secondary"
                    onClick={() => setAddOpen(true)}
                  >
                    <Plus size={17} />
                    {t(downloads.length === 0 ? "addFirst" : "newDownload")}
                  </button>
                </div>
              )}
              <div className="list-footer">
                <span>
                  {visible.length} {t("downloads")}
                </span>
                <span>
                  <span className="tiny-dot" />
                  {t("openSource")}
                </span>
              </div>
            </section>
            <section className="activity-panel">
              <div className="activity-header">
                <h2>
                  <Activity size={16} />
                  {t("network")}
                </h2>
                <span>
                  {t("lastMinute")}
                  <span className="activity-speed" dir="ltr">
                    {bytes(speed)}/s
                  </span>
                </span>
              </div>
              <div className="chart-container">
                <div className="chart-grid">
                  <i />
                  <i />
                  <i />
                </div>
                <svg
                  viewBox="0 0 1000 80"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={t("network")}
                >
                  <polygon
                    points={`0,80 ${chartPoints} 1000,80`}
                    fill="currentColor"
                    opacity="0.08"
                  />
                  <polyline
                    points={chartPoints}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="chart-baseline">0</span>
              </div>
            </section>
            <footer className="workspace-footer">
              <span>
                Rava<span className="footer-separator">/</span>
                {t("app")}
              </span>
              <button onClick={() => void run(() => api.external("github"))}>
                <Github size={13} />
                asgharhosseini
                <ArrowUpRight size={12} />
              </button>
            </footer>
          </div>
        ) : view === "settings" ? (
          <SettingsView
            settings={data.settings}
            queues={queueNames}
            downloads={downloads}
            refresh={refresh}
            online={connection === "online"}
            onSetupBrowser={() => setExtensionSetup(true)}
            t={t}
            onReset={async () => {
              const settings = await api.resetSettings();
              setData(await api.snapshot());
              setLocalLanguage(settings.language);
              notify(translator(settings.language)("saved"));
              refresh();
              return settings;
            }}
            onSave={async (settings) => {
              await api.saveSettings(settings);
              setData(await api.snapshot());
              setLocalLanguage(settings.language);
              notify(translator(settings.language)("saved"));
              refresh();
            }}
          />
        ) : view === "queues" ? (
          <QueueManager
            queues={queueNames}
            downloads={downloads}
            settings={data.settings}
            t={t}
            refresh={refresh}
            online={connection === "online"}
          />
        ) : view === "extensions" ? (
          <>
            <button
              className="button primary"
              onClick={() => setExtensionSetup(true)}
            >
              {localLanguage === "fa"
                ? "نصب افزونهٔ کروم"
                : "Set up Chrome extension"}
            </button>
            <ExtensionsView t={t} />
          </>
        ) : (
          <AboutView t={t} version={data.version} run={run} />
        )}
      </main>
      <ExtensionSetup
        language={localLanguage}
        ready={connection === "online"}
        manual={extensionSetup}
        onManualDone={setupDone}
      />
      {addOpen && (
        <AddDialog
          t={t}
          onClose={closeAdd}
          onDone={() => {
            setAddOpen(false);
            notify(
              localLanguage === "fa"
                ? "لینک برای پیش‌نمایش آماده شد"
                : "Link ready for review",
            );
            refresh();
          }}
        />
      )}
      {review && (
        <DownloadPreview
          key={review.id}
          item={review}
          settings={data.settings}
          queues={queueNames}
          done={reviewDone}
        />
      )}
      {completion && (
        <CompletionDialog
          key={completion.id}
          job={completion}
          t={t}
          done={completionDone}
        />
      )}
      {moveIds && (
        <MoveDialog
          ids={moveIds}
          queues={queueNames}
          t={t}
          onClose={() => setMoveIds(null)}
          done={() => {
            setMoveIds(null);
            setSelectedIds(new Set());
            notify(t("downloadsMoved"));
            refresh();
          }}
        />
      )}
      {detail && (
        <DetailDialog
          job={detail}
          t={t}
          onClose={closeDetail}
          run={run}
          refresh={refresh}
          settings={data.settings}
          queues={queueNames}
          online={connection === "online"}
        />
      )}
      {clearIds && (
        <Modal
          title={t("clearCompleted")}
          role="alertdialog"
          t={t}
          onClose={closeClear}
        >
          <div className="confirmation-body">
            <p>{t("clearCompletedConfirm")}</p>
            <strong>
              {clearIds.length} {t("downloads")}
            </strong>
            <div className="modal-footer">
              <button
                className="button secondary"
                data-dialog-initial-focus
                disabled={batchBusy}
                onClick={closeClear}
              >
                {t("cancel")}
              </button>
              <button
                className="button danger"
                disabled={batchBusy}
                onClick={() =>
                  void batch(async () => {
                    await api.clearCompleted(clearIds);
                    setClearIds(null);
                  }, t("clearedCompleted"))
                }
              >
                {batchBusy ? (
                  <LoaderCircle size={16} className="spin" />
                ) : (
                  <Trash2 size={16} />
                )}
                {t("clearCompleted")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {confirmId && (
        <Modal
          title={t("remove")}
          role="alertdialog"
          t={t}
          onClose={closeConfirm}
        >
          <div className="confirmation-body">
            <p>{t("removeConfirm")}</p>
            <div className="modal-footer">
              <button
                className="button secondary"
                data-dialog-initial-focus
                onClick={() => setConfirmId(null)}
              >
                {t("cancel")}
              </button>
              <button
                className="button danger"
                onClick={() => {
                  void control(confirmId, "remove");
                  setConfirmId(null);
                }}
              >
                {t("remove")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {notice && (
        <div
          className={`toast ${notice.error ? "toast-error" : ""}`}
          role={notice.error ? "alert" : "status"}
        >
          {notice.error ? <CircleAlert size={18} /> : <Check size={18} />}
          <span>{notice.text}</span>
          <button
            className="icon-button"
            onClick={() => setNotice(null)}
            aria-label={t("dismiss")}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
