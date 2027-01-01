import { useEffect, useState } from "react";
import {
  ListOrdered,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Settings2,
} from "lucide-react";
import { api, isDesktop } from "./api";
import { Modal, type T } from "./components";
import type { Download, Settings } from "./types";
import { QueueSettingsDialog } from "./QueueSettingsDialog";
import { bytes } from "./utils";

export function QueueManager({
  queues,
  downloads,
  settings,
  t,
  refresh,
  online,
  embedded = false,
}: {
  queues: string[];
  downloads: Download[];
  settings: Settings;
  t: T;
  refresh: () => void;
  online: boolean;
  embedded?: boolean;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{
    kind: "rename" | "delete";
    name: string;
  } | null>(null);
  const [newName, setNewName] = useState("");
  const [target, setTarget] = useState("Main queue");
  const [selected, setSelected] = useState("Main queue");
  const [profile, setProfile] = useState<string | null>(null);
  useEffect(() => {
    if (!queues.includes(selected)) setSelected("Main queue");
  }, [queues, selected]);
  async function action(
    task: () => Promise<unknown>,
    done: () => void = () => {},
  ) {
    setBusy(true);
    setError("");
    try {
      await task();
      done();
      refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const disabled = busy || !online || !isDesktop();
  return (
    <section
      className={
        embedded
          ? "queue-page embedded-queue-manager"
          : "settings-page queue-page"
      }
    >
      {embedded ? (
        <h2>{t("manageQueues")}</h2>
      ) : (
        <>
          <div className="page-eyebrow">RAVA / {t("queues")}</div>
          <h1>{t("manageQueues")}</h1>
        </>
      )}
      <div className="queue-controls" aria-label={t("actions")}>
        <label htmlFor="managed-queue">{t("queueFilter")}</label>
        <select
          id="managed-queue"
          value={selected}
          disabled={disabled}
          onChange={(e) => setSelected(e.target.value)}
        >
          {queues.map((q) => (
            <option key={q} value={q}>
              {q === "Main queue" ? t("mainQueue") : q}
            </option>
          ))}
        </select>
        <button
          className="button primary"
          disabled={disabled}
          onClick={() => void action(() => api.startQueue(selected))}
        >
          <Play size={16} />
          {t("startSelectedQueue")}
        </button>
        <button
          className="button secondary"
          disabled={disabled}
          onClick={() => void action(() => api.controlQueue(selected, true))}
        >
          {t("pauseQueue")}
        </button>
        <button
          className="button secondary"
          disabled={disabled}
          onClick={() => void action(() => api.controlQueue(selected, false))}
        >
          {t("resumeQueue")}
        </button>
        <button
          className="button secondary"
          disabled={disabled || Boolean(settings.downloads_paused)}
          onClick={() => void action(() => api.controlQueue(null, true))}
        >
          {t("pauseAll")}
        </button>
        <button
          className="button secondary"
          disabled={disabled}
          onClick={() => void action(() => api.controlQueue(null, false))}
        >
          {t("resumeAll")}
        </button>
      </div>
      <p className="field-hint">{t("queueActionsHint")}</p>
      <form
        className="queue-create"
        onSubmit={(e) => {
          e.preventDefault();
          void action(
            () => api.editQueue({ kind: "create", name: name.trim() }),
            () => setName(""),
          );
        }}
      >
        <label htmlFor="new-queue-name">{t("queueName")}</label>
        <div className="input-action">
          <input
            id="new-queue-name"
            required
            maxLength={80}
            value={name}
            disabled={disabled}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="button primary"
            disabled={disabled || !name.trim()}
          >
            <Plus size={16} />
            {t("createQueue")}
          </button>
        </div>
      </form>
      {error && !edit && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <ul className="queue-catalog" aria-label={t("queues")}>
        {queues.map((q) => {
          const jobs = downloads.filter((j) => j.queue === q);
          const options = settings.queue_options?.[q];
          const plan = options?.schedule;
          const known = jobs.every(
            (j) => j.total !== null || j.status === "completed",
          );
          const received = jobs.reduce((n, j) => n + j.downloaded, 0);
          const total = jobs.reduce((n, j) => n + (j.total ?? j.downloaded), 0);
          const progress =
            jobs.length === 0
              ? 0
              : known
                ? total
                  ? Math.min(100, (received / total) * 100)
                  : 100
                : undefined;
          const held = Boolean(
            settings.downloads_paused || settings.paused_queues?.includes(q),
          );
          const ownHeld = Boolean(settings.paused_queues?.includes(q));
          const planWaiting = Boolean(
            plan?.enabled &&
            (plan.finished ||
              Date.now() / 1000 < plan.start_at ||
              (plan.stop_at && Date.now() / 1000 >= plan.stop_at)),
          );
          return (
            <li key={q}>
              <span className="queue-symbol">
                <ListOrdered size={19} />
              </span>
              <div className="queue-description">
                <strong dir="auto">
                  {q === "Main queue" ? t("mainQueue") : q}
                </strong>
                <small>
                  {jobs.length} {t("downloads")} ·{" "}
                  {t(
                    held ? "paused" : planWaiting ? "scheduled" : "queueReady",
                  )}
                </small>
              </div>
              <div className="queue-row-actions">
                <button
                  className="icon-button"
                  disabled={disabled}
                  aria-label={`${t("queueSettings")}: ${q}`}
                  title={t("queueSettings")}
                  onClick={() => setProfile(q)}
                >
                  <Settings2 size={16} />
                </button>
                <button
                  className="icon-button"
                  disabled={disabled}
                  title={t(ownHeld ? "resumeQueue" : "pauseQueue")}
                  aria-label={`${t(ownHeld ? "resumeQueue" : "pauseQueue")}: ${q}`}
                  onClick={() =>
                    void action(() => api.controlQueue(q, !ownHeld))
                  }
                >
                  {ownHeld ? <Play size={16} /> : <Pause size={16} />}
                </button>
                <button
                  className="icon-button"
                  disabled={disabled || q === "Main queue"}
                  title={
                    q === "Main queue"
                      ? t("mainQueueProtected")
                      : t("renameQueue")
                  }
                  aria-label={`${t("renameQueue")}: ${q}`}
                  onClick={() => {
                    setEdit({ kind: "rename", name: q });
                    setNewName(q);
                    setError("");
                  }}
                >
                  <Pencil size={16} />
                </button>
                <button
                  className="icon-button danger-hover"
                  disabled={disabled || q === "Main queue"}
                  title={
                    q === "Main queue"
                      ? t("mainQueueProtected")
                      : t("deleteQueue")
                  }
                  aria-label={`${t("deleteQueue")}: ${q}`}
                  onClick={() => {
                    setEdit({ kind: "delete", name: q });
                    setTarget("Main queue");
                    setError("");
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <div className="queue-summary">
                <div className="queue-summary-line">
                  <span>
                    {jobs.filter((j) => j.status === "downloading").length} /{" "}
                    {Math.min(
                      settings.max_downloads,
                      options?.max_downloads ?? settings.max_downloads,
                    )}{" "}
                    {t("activeTransfers")}
                  </span>
                  <span>
                    {
                      jobs.filter(
                        (j) =>
                          j.status === "queued" || j.status === "scheduled",
                      ).length
                    }{" "}
                    {t("queued")} ·{" "}
                    {jobs.filter((j) => j.status === "paused").length}{" "}
                    {t("paused")}
                  </span>
                </div>
                <progress
                  aria-label={`${t("queueProgress")}: ${q}`}
                  max="100"
                  value={progress}
                />
                <div className="queue-summary-line">
                  <span dir="ltr">
                    {bytes(received)} / {known ? bytes(total) : "—"}
                  </span>
                  <span>
                    {jobs.filter((j) => j.status === "completed").length} /{" "}
                    {jobs.length} {t("completed")}
                  </span>
                </div>
                {plan && (
                  <div className="queue-plan-status">
                    <span>
                      {t(
                        !plan.enabled
                          ? "queueScheduleOff"
                          : plan.finished
                            ? "queueScheduleFinished"
                            : plan.started
                              ? "queueScheduleRunning"
                              : "queueNextStart",
                      )}
                    </span>
                    <time>
                      {new Date(plan.start_at * 1000).toLocaleString(
                        settings.language,
                      )}
                    </time>
                    {plan.stop_at && (
                      <span>
                        {t("queueStopTime")}:{" "}
                        {new Date(plan.stop_at * 1000).toLocaleString(
                          settings.language,
                        )}
                      </span>
                    )}
                    {plan.enabled && (
                      <button
                        className="text-button"
                        disabled={disabled}
                        onClick={() =>
                          void action(() =>
                            api.saveQueueOptions(q, {
                              end_action: options?.end_action || "none",
                              max_downloads: options?.max_downloads ?? null,
                              order: options?.order || "oldest",
                              schedule: { ...plan, enabled: false },
                            }),
                          )
                        }
                      >
                        {t("disableQueueSchedule")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {profile && (
        <QueueSettingsDialog
          key={profile}
          queue={profile}
          options={settings.queue_options?.[profile]}
          t={t}
          close={() => setProfile(null)}
          done={() => {
            setProfile(null);
            refresh();
          }}
        />
      )}
      {edit && (
        <Modal
          title={t(edit.kind === "rename" ? "renameQueue" : "deleteQueue")}
          t={t}
          role={edit.kind === "delete" ? "alertdialog" : "dialog"}
          onClose={() => {
            if (!busy) setEdit(null);
          }}
        >
          <form
            className="dialog-form"
            onSubmit={(e) => {
              e.preventDefault();
              const choice = edit;
              void action(
                () =>
                  api.editQueue(
                    choice.kind === "rename"
                      ? {
                          kind: "rename",
                          name: choice.name,
                          new_name: newName.trim(),
                        }
                      : { kind: "delete", name: choice.name, target },
                  ),
                () => setEdit(null),
              );
            }}
          >
            <strong dir="auto">{edit.name}</strong>
            {edit.kind === "rename" ? (
              <>
                <label htmlFor="rename-queue">{t("queueName")}</label>
                <input
                  id="rename-queue"
                  required
                  maxLength={80}
                  value={newName}
                  disabled={busy}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </>
            ) : (
              <>
                <p className="field-hint">{t("deleteQueueHint")}</p>
                <label htmlFor="remove-queue-target">
                  {t("queueDestination")}
                </label>
                <select
                  id="remove-queue-target"
                  required
                  value={target}
                  disabled={busy}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {queues
                    .filter((q) => q !== edit.name)
                    .map((q) => (
                      <option key={q} value={q}>
                        {q === "Main queue" ? t("mainQueue") : q}
                      </option>
                    ))}
                </select>
              </>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <footer className="modal-footer">
              <button
                type="button"
                data-dialog-initial-focus
                className="button secondary"
                disabled={busy}
                onClick={() => setEdit(null)}
              >
                {t("cancel")}
              </button>
              <button
                className={`button ${edit.kind === "delete" ? "danger" : "primary"}`}
                disabled={busy || (edit.kind === "rename" && !newName.trim())}
              >
                {busy && <LoaderCircle size={16} className="spin" />}
                {t(edit.kind === "rename" ? "save" : "deleteQueue")}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </section>
  );
}
