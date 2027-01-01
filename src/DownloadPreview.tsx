import { useCallback, useEffect, useRef, useState } from "react";
import { EndActionOptions } from "./EndActions";
import type { EndAction } from "./types";
import {
  ArrowDownToLine,
  File,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { api } from "./api";
import { chooseDirectory, Modal } from "./components";
import { translator } from "./i18n";
import type { DestinationCheck, Intake, PreviewInfo, Settings } from "./types";
import { bytes, hostname } from "./utils";

export function DownloadPreview({
  item,
  settings,
  queues,
  done,
}: {
  item: Intake;
  settings: Settings;
  queues: string[];
  done: () => void;
}) {
  const fa = settings.language === "fa";
  const label = (en: string, persian: string) => (fa ? persian : en);
  const t = translator(settings.language);
  const source = item.request;
  const streaming = Boolean(source.media);
  const [filename, setFilename] = useState(
    source.filename || decodeName(source.url),
  );
  const [directory, setDirectory] = useState(
    source.directory || settings.last_download_dir || settings.download_dir,
  );
  const [queue, setQueue] = useState(
    source.queue ||
      (settings.remember_last_queue !== false
        ? settings.last_queue
        : settings.default_queue) ||
      settings.default_queue ||
      "Main queue",
  );
  const [remember, setRemember] = useState(Boolean(settings.last_download_dir));
  const [mode, setMode] = useState(
    source.paused ? "queue" : source.start_at ? "schedule" : "start",
  );
  const [time, setTime] = useState(
    source.start_at
      ? new Date(
          source.start_at * 1000 - new Date().getTimezoneOffset() * 60000,
        )
          .toISOString()
          .slice(0, 16)
      : "",
  );
  const [connections, setConnections] = useState(
    source.connection_limit || settings.connections,
  );
  const [speed, setSpeed] = useState(
    streaming ? 0 : (source.speed_limit_kib ?? settings.speed_limit_kib),
  );
  const [sha, setSha] = useState(source.expected_sha256 || "");
  const [endAction, setEndAction] = useState<EndAction | "">(
    source.end_action ?? "",
  );
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [checked, setChecked] = useState<DestinationCheck | null>(null);
  const [pathError, setPathError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(
    item.expires_at - Math.floor(Date.now() / 1000),
  );
  const dirtyName = useRef(
    Boolean(source.filename && !source.filename_is_suggestion),
  );
  const dirtyDirectory = useRef(Boolean(source.directory));
  const recovery = item.state === "committed";
  useEffect(() => {
    let stopped = false;
    setLoading(true);
    api
      .preview(source)
      .then((value) => {
        if (stopped) return;
        setInfo(value);
        if (!dirtyName.current) setFilename(value.filename);
        if (!dirtyDirectory.current) setDirectory(value.directory);
      })
      .catch((e) => {
        if (!stopped) setError(String(e));
      })
      .finally(() => {
        if (!stopped) setLoading(false);
      });
    return () => {
      stopped = true;
    };
  }, [item.id, retry]);
  useEffect(() => {
    let stopped = false;
    setChecked(null);
    setPathError("");
    const timer = setTimeout(() => {
      api
        .destination(directory, filename, info?.size ?? null)
        .then((value) => {
          if (!stopped) setChecked(value);
        })
        .catch((e) => {
          if (!stopped) setPathError(String(e));
        });
    }, 350);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [directory, filename, info?.size]);
  useEffect(() => {
    const timer = setInterval(
      () => setRemaining(item.expires_at - Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [item.expires_at]);
  const cancel = useCallback(() => {
    if (busy) return;
    setBusy(true);
    api
      .decline(item.id)
      .then(done)
      .catch((e) => {
        setError(String(e));
        setBusy(false);
      });
  }, [busy, item.id, done]);
  return (
    <Modal
      title={label("Review download", "پیش‌نمایش و تنظیمات دانلود")}
      t={t}
      onClose={cancel}
    >
      <form
        className="dialog-form preview-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setError("");
          const start =
            mode === "schedule"
              ? Math.floor(new Date(time).getTime() / 1000)
              : undefined;
          if (mode === "schedule" && (!start || start <= Date.now() / 1000)) {
            setError(t("scheduleInvalid"));
            return;
          }
          if (sha && !/^[a-f\d]{64}$/i.test(sha)) {
            setError(t("shaInvalid"));
            return;
          }
          if (item.capture && !recovery && remaining <= 0) {
            setError(
              label(
                "The browser request expired. Its download will continue in the browser.",
                "مهلت درخواست تمام شد؛ دانلود در مرورگر ادامه می‌یابد.",
              ),
            );
            return;
          }
          dirtyName.current = true;
          dirtyDirectory.current = true;
          setBusy(true);
          try {
            const destination = await api.destination(
              directory,
              filename,
              info?.size ?? null,
            );
            if (destination.exists)
              throw new Error(
                label(
                  "A file with this name exists. Choose a different filename.",
                  "فایلی با این نام وجود دارد؛ نام دیگری انتخاب کنید.",
                ),
              );
            await api.confirm(
              item.id,
              {
                ...source,
                filename,
                filename_is_suggestion: false,
                directory,
                queue: queue.trim(),
                paused: mode === "queue",
                start_at: start,
                connection_limit: streaming ? 1 : connections,
                speed_limit_kib: streaming ? 0 : speed,
                expected_sha256: sha || undefined,
                end_action: endAction || null,
              },
              remember,
              info?.size ?? null,
            );
            done();
          } catch (e) {
            setError(String(e));
            setBusy(false);
          }
        }}
      >
        <div className="preview-summary">
          <span className="file-icon large">
            <File size={27} />
          </span>
          <div>
            <strong dir="auto">{filename}</strong>
            <span>{hostname(source.url)}</span>
          </div>
          <span className="preview-size">
            {loading ? (
              <LoaderCircle size={16} className="spin" />
            ) : info?.size != null ? (
              bytes(info.size)
            ) : (
              label("Size unknown", "حجم نامشخص")
            )}
          </span>
        </div>
        <div className="preview-meta">
          <span>
            {info?.mime || label("File type unknown", "نوع فایل نامشخص")}
          </span>
          <button
            type="button"
            className="text-button"
            disabled={loading}
            onClick={() => {
              setError("");
              setRetry((n) => n + 1);
            }}
          >
            <RefreshCw size={13} />
            {label("Refresh info", "بررسی دوباره")}
          </button>
        </div>
        {info?.warning && (
          <p className="info-note">
            {label(
              info.warning,
              "دریافت اطلاعات کامل فایل ممکن نشد. حجم نامشخص است؛ می‌توانید دوباره بررسی کنید یا دانلود را تأیید کنید.",
            )}
          </p>
        )}
        {item.capture && !recovery && (
          <p className="preview-hold" role="status">
            {label(
              `Browser download paused · ${Math.max(0, remaining)}s to confirm`,
              `دانلود مرورگر موقتاً متوقف است · ${Math.max(0, remaining)} ثانیه برای تأیید`,
            )}
          </p>
        )}
        {recovery && (
          <p className="form-error" role="alert">
            {label(
              "The browser did not finish its handoff. Check or cancel its download before starting this saved link in Rava.",
              "مرورگر تحویل را نهایی نکرده است. پیش از شروع این لینک ذخیره‌شده در Rava، دانلود مربوط به آن را در مرورگر بررسی یا لغو کنید.",
            )}
          </p>
        )}
        <label htmlFor="preview-filename">{t("filename")}</label>
        <input
          id="preview-filename"
          value={filename}
          dir="auto"
          maxLength={180}
          required
          onChange={(e) => {
            dirtyName.current = true;
            setFilename(e.target.value);
          }}
        />
        <label htmlFor="preview-directory">{t("destination")}</label>
        <div className="input-action">
          <FolderOpen size={17} />
          <input
            id="preview-directory"
            value={directory}
            dir="ltr"
            required
            onChange={(e) => {
              dirtyDirectory.current = true;
              setDirectory(e.target.value);
            }}
          />
          <button
            type="button"
            onClick={async () => {
              try {
                const selected = await chooseDirectory();
                if (selected) {
                  dirtyDirectory.current = true;
                  setDirectory(selected);
                }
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
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          {label(
            "Remember this exact folder for next downloads",
            "این مسیر دقیق برای دانلودهای بعدی حفظ شود",
          )}
        </label>
        <div className="form-grid">
          <div>
            <label htmlFor="preview-queue">
              {label("Choose or create a queue", "انتخاب یا ساخت صف دانلود")}
            </label>
            <input
              id="preview-queue"
              value={queue}
              required
              maxLength={80}
              list="preview-queues"
              onChange={(e) => setQueue(e.target.value)}
            />
            <datalist id="preview-queues">
              {[...new Set(queues)].map((q) => (
                <option key={q} value={q} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="preview-mode">
              {label("After confirmation", "پس از تأیید")}
            </label>
            <select
              id="preview-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="start">
                {label("Start download", "شروع دانلود")}
              </option>
              <option value="queue">
                {label("Queue without starting", "افزودن به صف بدون شروع")}
              </option>
              <option value="schedule">
                {label("Schedule for later", "زمان‌بندی برای بعد")}
              </option>
            </select>
          </div>
        </div>
        {mode === "schedule" && (
          <>
            <label htmlFor="preview-time">{t("schedule")}</label>
            <input
              id="preview-time"
              type="datetime-local"
              value={time}
              required
              onChange={(e) => setTime(e.target.value)}
            />
          </>
        )}
        <details className="advanced">
          <summary>{t("advanced")}</summary>
          <label htmlFor="preview-end-action">{t("afterDownload")}</label>
          <select
            id="preview-end-action"
            disabled={busy || recovery}
            value={endAction}
            onChange={(e) => setEndAction(e.target.value as EndAction | "")}
          >
            <EndActionOptions t={t} inherit />
          </select>
          <p className="field-hint">{t("endActionHint")}</p>
          <div className="form-grid">
            <div>
              <label htmlFor="preview-connections">
                {label("Connections", "تعداد اتصال‌ها")}
              </label>
              <input
                id="preview-connections"
                disabled={streaming}
                type="number"
                min="1"
                max="16"
                required
                value={connections}
                onChange={(e) => setConnections(Number(e.target.value))}
              />
            </div>
            <div>
              <label htmlFor="preview-speed">
                {label(
                  "Speed limit (KiB/s) · 0 = unlimited",
                  "محدودیت سرعت (KiB/s) · صفر = نامحدود",
                )}
              </label>
              <input
                id="preview-speed"
                disabled={streaming}
                type="number"
                min="0"
                step="1"
                required
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              />
            </div>
          </div>
          <label htmlFor="preview-sha">{t("checksum")}</label>
          <input
            id="preview-sha"
            dir="ltr"
            value={sha}
            maxLength={64}
            onChange={(e) => setSha(e.target.value.trim())}
          />
          <p className="field-hint">
            {streaming
              ? label(
                  "Streaming video uses FFmpeg. Connection/rate limits are unavailable; pausing restarts the transfer.",
                  "ویدیوی استریم با FFmpeg ذخیره می‌شود؛ محدودیت اتصال و سرعت ندارد و ادامه پس از توقف از ابتدا شروع می‌شود.",
                )
              : label(
                  "These limits apply to this download only.",
                  "این محدودیت‌ها فقط برای همین دانلود اعمال می‌شوند.",
                )}
          </p>
        </details>
        <div className="preview-path">
          <span>{label("Final destination", "مسیر نهایی ذخیره")}</span>
          <code dir="ltr">
            {checked?.path ||
              `${directory}${directory.includes("\\") ? "\\" : "/"}${filename}`}
          </code>
          {checked?.available != null && (
            <small>
              {label("Free space", "فضای آزاد")}: {bytes(checked.available)}
            </small>
          )}
        </div>
        {checked?.exists && (
          <p className="form-error" role="alert">
            {label(
              "This filename exists. Rename the file to continue.",
              "این نام فایل موجود است؛ برای ادامه نام دیگری وارد کنید.",
            )}
          </p>
        )}
        {pathError && (
          <p className="form-error" role="alert">
            {pathError}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={cancel}
          >
            {t("cancel")}
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={
              busy ||
              Boolean(pathError) ||
              checked?.exists ||
              (!recovery && remaining <= 0)
            }
          >
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <ArrowDownToLine size={16} />
            )}
            {label("Confirm download", "تأیید دانلود")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function decodeName(url: string) {
  try {
    return decodeURIComponent(
      new URL(url).pathname.split("/").pop() || "download.bin",
    );
  } catch {
    return "download.bin";
  }
}
