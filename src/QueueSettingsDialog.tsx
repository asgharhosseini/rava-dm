import { useState } from "react";
import { api } from "./api";
import { Modal, type T } from "./components";
import type { QueueOptions } from "./types";
import { EndActionOptions } from "./EndActions";

export function localTime(value?: number | null) {
  if (!value) return "";
  const date = new Date(value * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function QueueSettingsDialog({
  queue,
  options,
  t,
  close,
  done,
}: {
  queue: string;
  options?: QueueOptions;
  t: T;
  close: () => void;
  done: () => void;
}) {
  const [limit, setLimit] = useState(options?.max_downloads?.toString() || "");
  const [order, setOrder] = useState<QueueOptions["order"]>(
    options?.order || "oldest",
  );
  const [enabled, setEnabled] = useState(Boolean(options?.schedule?.enabled));
  const [start, setStart] = useState(localTime(options?.schedule?.start_at));
  const [stop, setStop] = useState(localTime(options?.schedule?.stop_at));
  const [busy, setBusy] = useState(false);
  const [endAction, setEndAction] = useState(options?.end_action || "none");
  const [error, setError] = useState("");
  return (
    <Modal
      title={t("queueSettings")}
      t={t}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const startAt = start
            ? Math.floor(new Date(start).getTime() / 1000)
            : null;
          const stopAt = stop
            ? Math.floor(new Date(stop).getTime() / 1000)
            : null;
          if (
            (enabled && !startAt) ||
            (stopAt && (!startAt || stopAt <= startAt))
          ) {
            setError(t("queueScheduleInvalid"));
            return;
          }
          setBusy(true);
          try {
            await api.saveQueueOptions(queue, {
              max_downloads: limit ? Number(limit) : null,
              order,
              end_action: endAction,
              schedule: startAt
                ? { enabled, start_at: startAt, stop_at: stopAt }
                : null,
            });
            done();
          } catch (e) {
            setError(String(e));
            setBusy(false);
          }
        }}
      >
        <strong dir="auto">
          {queue === "Main queue" ? t("mainQueue") : queue}
        </strong>
        <label htmlFor="queue-concurrency">{t("queueConcurrency")}</label>
        <input
          id="queue-concurrency"
          type="number"
          min="1"
          max="16"
          value={limit}
          disabled={busy}
          placeholder={t("inheritGlobal")}
          onChange={(e) => setLimit(e.target.value)}
        />
        <p className="field-hint">{t("queueConcurrencyHint")}</p>
        <label htmlFor="queue-order">{t("queueOrder")}</label>
        <select
          id="queue-order"
          value={order}
          disabled={busy}
          onChange={(e) => setOrder(e.target.value as QueueOptions["order"])}
        >
          <option value="oldest">{t("orderOldest")}</option>
          <option value="newest">{t("orderNewest")}</option>
          <option value="name">{t("orderName")}</option>
          <option value="size">{t("orderSize")}</option>
        </select>
        <label htmlFor="queue-end-action">{t("afterQueue")}</label>
        <select
          id="queue-end-action"
          disabled={busy}
          value={endAction}
          onChange={(e) => setEndAction(e.target.value as typeof endAction)}
        >
          <EndActionOptions t={t} />
        </select>
        <p className="field-hint">{t("queueEndHint")}</p>
        <h3 className="queue-plan-heading">{t("queueSchedule")}</h3>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          {t("enableQueueSchedule")}
        </label>
        <div className="form-grid">
          <div>
            <label htmlFor="queue-start">{t("queueStartTime")}</label>
            <input
              id="queue-start"
              type="datetime-local"
              dir="ltr"
              value={start}
              required={enabled}
              disabled={busy}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="queue-stop">{t("queueStopTime")}</label>
            <input
              id="queue-stop"
              type="datetime-local"
              dir="ltr"
              value={stop}
              disabled={busy}
              onChange={(e) => setStop(e.target.value)}
            />
          </div>
        </div>
        <p className="field-hint">{t("queueScheduleHint")}</p>
        <p className="field-hint">{t("queueActionsHint")}</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-footer">
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            data-dialog-initial-focus
            onClick={close}
          >
            {t("cancel")}
          </button>
          <button className="button primary" disabled={busy}>
            {t("saveQueueSettings")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
