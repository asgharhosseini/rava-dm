import { useCallback, useEffect, useState } from "react";
import {
  Check,
  FolderOpen,
  LoaderCircle,
  Pause,
  Play,
  Settings2,
  ExternalLink,
} from "lucide-react";
import { api } from "./api";
import { Modal, type T } from "./components";
import type { Download, Settings } from "./types";
import { bytes, percent, remaining } from "./utils";
import { EndActionOptions } from "./EndActions";
import type { EndAction } from "./types";

export function CompletionDialog({
  job,
  t,
  done,
}: {
  job: Download;
  t: T;
  done: () => void;
}) {
  const [disable, setDisable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.acknowledgeCompletion(job.id, disable);
      done();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }, [busy, disable, job.id, done]);
  async function open(kind: "file" | "folder" | "with") {
    setBusy(true);
    setError("");
    try {
      const opened =
        kind === "with"
          ? await api.openWith(job.id)
          : kind === "file"
            ? await api.openFile(job.id)
            : await api.openFolder(job.id);
      if (opened === false) {
        setBusy(false);
        return;
      }
      await api.acknowledgeCompletion(job.id, disable);
      done();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return (
    <Modal title={t("completionTitle")} t={t} onClose={() => void close()}>
      <div className="completion-body">
        <div className="completion-file">
          <span className="completion-check">
            <Check size={25} />
          </span>
          <div>
            <h3 dir="auto">{job.filename}</h3>
            <span dir="ltr">{bytes(job.total ?? job.downloaded)}</span>
          </div>
        </div>
        <p className="completion-path" dir="ltr">
          {job.directory}
        </p>
        <div className="completion-actions">
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void open("file")}
          >
            <ExternalLink size={16} />
            {t("openFile")}
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void open("folder")}
          >
            <FolderOpen size={16} />
            {t("openFolder")}
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void open("with")}
          >
            {t("openWith")}
          </button>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={disable}
            disabled={busy}
            onChange={(e) => setDisable(e.target.checked)}
          />
          {t("dontShowCompletion")}
        </label>
        <p className="field-hint">{t("completionPreferenceHint")}</p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          <button
            className="button secondary"
            data-dialog-initial-focus
            disabled={busy}
            onClick={() => void close()}
          >
            {busy ? <LoaderCircle size={16} className="spin" /> : null}
            {t("close")}
          </button>
        </footer>
      </div>
    </Modal>
  );
}

export function TransferPanel({
  job,
  settings,
  queues,
  t,
  refresh,
  online,
  view = "all",
}: {
  job: Download;
  settings: Settings;
  queues: string[];
  t: T;
  refresh: () => void;
  online: boolean;
  view?: "all" | "progress" | "settings";
}) {
  const [connections, setConnections] = useState(
    job.connection_limit?.toString() || "",
  );
  const [speed, setSpeed] = useState(job.speed_limit_kib?.toString() ?? "");
  const [target, setTarget] = useState(job.queue);
  const [endAction, setEndAction] = useState<EndAction | "">(
    job.end_action ?? "",
  );
  useEffect(() => setEndAction(job.end_action ?? ""), [job.id, job.end_action]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setConnections(job.connection_limit?.toString() || "");
    setSpeed(job.speed_limit_kib?.toString() ?? "");
  }, [job.id, job.connection_limit, job.speed_limit_kib]);
  useEffect(() => setTarget(job.queue), [job.id, job.queue]);
  const running = ["downloading", "queued", "scheduled"].includes(job.status);
  const determinate = job.total !== null || job.status === "completed";
  const disabled = busy || !online || job.status === "pausing";
  async function action(task: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await task();
      refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="transfer-panel" aria-label={t("transferProgress")}>
      {view !== "settings" && (
        <>
          <div className="transfer-caption">
            <strong>{t(job.status)}</strong>
            <span dir="ltr">
              {determinate ? `${Math.floor(percent(job))}%` : "—"}
            </span>
          </div>
          <progress
            className="transfer-progress"
            aria-label={t("progress")}
            max={determinate ? 100 : undefined}
            value={determinate ? percent(job) : undefined}
          />
          <div className="transfer-metrics">
            <div>
              <span>{t("receivedBytes")}</span>
              <strong dir="ltr">
                {bytes(job.downloaded)} / {bytes(job.total)}
              </strong>
            </div>
            <div>
              <span>{t("speed")}</span>
              <strong dir="ltr">
                {job.status === "downloading" ? `${bytes(job.speed)}/s` : "—"}
              </strong>
            </div>
            <div>
              <span>{t("remaining")}</span>
              <strong dir="ltr">{remaining(job)}</strong>
            </div>
            <div>
              <span>{t("connections")}</span>
              <strong dir="ltr">
                {job.media
                  ? job.connections
                  : `${job.connections} / ${job.connection_limit ?? settings.connections}`}
              </strong>
            </div>
          </div>
          {job.status !== "completed" && (
            <button
              className="button secondary compact"
              disabled={disabled}
              onClick={() =>
                void action(() =>
                  api.control(job.id, running ? "pause" : "resume"),
                )
              }
            >
              {running ? <Pause size={15} /> : <Play size={15} />}{" "}
              {t(
                running
                  ? "pause"
                  : job.status === "failed"
                    ? "retry"
                    : "resume",
              )}
            </button>
          )}
        </>
      )}
      {view !== "progress" && (
        <>
          {job.status !== "completed" && (
            <form
              className="transfer-end-action"
              onSubmit={(e) => {
                e.preventDefault();
                void action(() =>
                  api.setDownloadEndAction(job.id, endAction || null),
                );
              }}
            >
              <label htmlFor="job-end-action">{t("afterDownload")}</label>
              <select
                id="job-end-action"
                value={endAction}
                disabled={disabled}
                onChange={(e) => setEndAction(e.target.value as EndAction | "")}
              >
                <EndActionOptions t={t} inherit />
              </select>
              <p className="field-hint">{t("endActionHint")}</p>
              <button
                className="button secondary compact"
                disabled={
                  disabled || (endAction || null) === (job.end_action ?? null)
                }
              >
                {t("saveEndAction")}
              </button>
            </form>
          )}
          {job.status !== "completed" && (
            <form
              className="transfer-settings"
              onSubmit={(e) => {
                e.preventDefault();
                void action(() =>
                  api.setDownloadLimits(
                    job.id,
                    connections === "" ? null : Number(connections),
                    speed === "" ? null : Number(speed),
                  ),
                );
              }}
            >
              <h3>
                <Settings2 size={15} />
                {t("settings")}
              </h3>
              <div className="form-grid">
                <div>
                  <label htmlFor="job-connections">{t("connections")}</label>
                  <select
                    id="job-connections"
                    disabled={disabled || Boolean(job.media)}
                    value={connections}
                    onChange={(e) => setConnections(e.target.value)}
                  >
                    <option value="">{t("inheritGlobal")}</option>
                    {Array.from({ length: 16 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="job-speed">{t("speedLimit")}</label>
                  <input
                    id="job-speed"
                    type="number"
                    min="0"
                    max="1000000000"
                    placeholder={t("inheritGlobal")}
                    value={speed}
                    disabled={disabled || Boolean(job.media)}
                    onChange={(e) => setSpeed(e.target.value)}
                  />
                </div>
              </div>
              <p className="field-hint">
                {t(job.media ? "streamLimitsHint" : "limitsCheckpointHint")}
              </p>
              {!job.media && (
                <button
                  className="button secondary compact"
                  disabled={disabled}
                >
                  {t("applyLimits")}
                </button>
              )}
            </form>
          )}
          <form
            className="transfer-move"
            onSubmit={(e) => {
              e.preventDefault();
              void action(() => api.moveDownloads([job.id], target));
            }}
          >
            <label htmlFor="job-queue">{t("queueDestination")}</label>
            <div className="input-action">
              <select
                id="job-queue"
                value={target}
                disabled={disabled}
                onChange={(e) => setTarget(e.target.value)}
              >
                {queues.map((q) => (
                  <option key={q} value={q}>
                    {q === "Main queue" ? t("mainQueue") : q}
                  </option>
                ))}
              </select>
              <button
                className="button secondary compact"
                disabled={disabled || target === job.queue}
              >
                {t("moveToQueue")}
              </button>
            </div>
          </form>
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function MoveDialog({
  ids,
  queues,
  t,
  done,
  onClose,
}: {
  ids: string[];
  queues: string[];
  t: T;
  done: () => void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal
      title={t("moveSelected")}
      t={t}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await api.moveDownloads(ids, target);
            done();
          } catch (e) {
            setError(String(e));
            setBusy(false);
          }
        }}
      >
        <p>
          {ids.length} {t("selectedDownloads")}
        </p>
        <label htmlFor="move-queue">{t("queueDestination")}</label>
        <select
          id="move-queue"
          required
          disabled={busy}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">{t("selectQueueTarget")}</option>
          {queues.map((q) => (
            <option key={q} value={q}>
              {q === "Main queue" ? t("mainQueue") : q}
            </option>
          ))}
        </select>
        <p className="field-hint">{t("limitsCheckpointHint")}</p>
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
            data-dialog-initial-focus
            onClick={onClose}
          >
            {t("cancel")}
          </button>
          <button className="button primary" disabled={busy || !target}>
            {busy && <LoaderCircle size={16} className="spin" />}
            {t("moveToQueue")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
