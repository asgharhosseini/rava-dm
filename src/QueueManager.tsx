import { useState } from "react";
import {
  ListOrdered,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { api, isDesktop } from "./api";
import { Modal, type T } from "./components";
import type { Download, Settings } from "./types";

export function QueueManager({
  queues,
  downloads,
  settings,
  t,
  refresh,
  online,
}: {
  queues: string[];
  downloads: Download[];
  settings: Settings;
  t: T;
  refresh: () => void;
  online: boolean;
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
    <section className="settings-page queue-page">
      <div className="page-eyebrow">RAVA / {t("queues")}</div>
      <h1>{t("manageQueues")}</h1>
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
          const held = Boolean(
            settings.downloads_paused || settings.paused_queues?.includes(q),
          );
          const ownHeld = Boolean(settings.paused_queues?.includes(q));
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
                  {downloads.filter((j) => j.queue === q).length}{" "}
                  {t("downloads")} · {t(held ? "paused" : "queueReady")}
                </small>
              </div>
              <div className="queue-row-actions">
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
            </li>
          );
        })}
      </ul>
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
