import { useEffect, useState } from "react";
import type { ServicePlanItem } from "@smart-church/contracts";
import { translate } from "./i18n";
import { formatHeadingDuration } from "./ServicePlanHeadingEditor";

type Item = { id: string; title: string; startTime?: string; dayOffset?: number; headingDuration?: number; hidden: boolean };
type Payload = { sourceId: string; items: Item[]; locked: boolean; timePlan: ServicePlanItem[]; error?: string };

export function writeAgendaItemVisibility({ targetId, sourceId, itemId, hidden, departmentId, csrfToken, signal }: {
  targetId: string; sourceId: string; itemId: string; hidden: boolean; departmentId: string; csrfToken: string; signal?: AbortSignal;
}) {
  return fetch("/api/events/" + encodeURIComponent(targetId) + "/shared-agenda/visibility/" + encodeURIComponent(itemId), {
    method: "PUT",
    headers: { "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
    body: JSON.stringify({ expectedSourceId: sourceId, hidden }),
    signal,
  });
}

export function AgendaItemVisibility({ targetId, sourceId, departmentId, csrfToken, locked = false, onPlanChanged }: {
  targetId: string; sourceId: string; departmentId: string; csrfToken: string; locked?: boolean; onPlanChanged: (plan: ServicePlanItem[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>();
  const [loadedLocked, setLoadedLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = "/api/events/" + targetId + "/shared-agenda/visibility";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(path, { signal: controller.signal, headers: { "x-department-id": departmentId } }).then(async (response) => {
      const data = await response.json() as Payload;
      if (!response.ok || data.sourceId !== sourceId) throw new Error(data.error);
      if (!controller.signal.aborted) {
        setItems(data.items);
        setLoadedLocked(data.locked);
      }
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : translate("events.sharedAgendaVisibilityFailed"));
    });
    return () => controller.abort();
  }, [departmentId, locked, open, path, sourceId]);

  async function save(item: Item, hidden: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await writeAgendaItemVisibility({ targetId, sourceId, itemId: item.id, hidden, departmentId, csrfToken });
      const data = await response.json() as Payload;
      if (data.locked === true) setLoadedLocked(true);
      if (!response.ok || data.sourceId !== sourceId || !Array.isArray(data.timePlan)) throw new Error(data.error);
      setItems(data.items);
      onPlanChanged(data.timePlan);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : translate("events.sharedAgendaVisibilityFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <details onToggle={(event) => {
    setOpen(event.currentTarget.open);
    if (event.currentTarget.open) { setError(""); setItems(undefined); }
  }}>
    <summary>{translate("events.sharedAgendaVisibility")}</summary>
    {open && items && <fieldset disabled={busy || locked || loadedLocked}>
      <legend>{translate("events.sharedAgendaVisibilityLegend")}</legend>
      {(locked || loadedLocked) && <p>This service plan is final and locked. Visibility cannot be changed until it is reopened.</p>}
      {items.length ? items.map((item, index) => <label key={item.id}>
        <input type="checkbox" checked={!item.hidden} onChange={(event) => void save(item, !event.target.checked)} />
        {index + 1}. {item.title}{item.headingDuration !== undefined ? " · " + formatHeadingDuration(item.headingDuration) : ""}{item.startTime ? " · " + item.startTime : ""}{item.dayOffset ? " (" + (item.dayOffset > 0 ? "+" : "") + item.dayOffset + "d)" : ""}
      </label>) : <p>{translate("events.sharedAgendaVisibilityEmpty")}</p>}
    </fieldset>}
    {open && !items && !error && <p role="status">{translate("events.sharedAgendaVisibilityLoading")}</p>}
    {open && error && <p role="alert">{error}</p>}
  </details>;
}
