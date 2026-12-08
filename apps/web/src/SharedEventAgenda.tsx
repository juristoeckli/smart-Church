import { useEffect, useRef, useState } from "react";
import { scheduleServicePlan, servicePlanHeadingDurations, type ServiceEvent, type ServicePlanItem } from "@smart-church/contracts";
import { AgendaItemVisibility, writeAgendaItemVisibility } from "./AgendaItemVisibility";
import { translate } from "./i18n";
import { formatHeadingDuration } from "./ServicePlanHeadingEditor";

type UpdatePlan = (eventId: string, sourceId: string, plan: ServicePlanItem[]) => void;

function SharedAgendaTimetable({ source, linked, formatTime, canManage, departmentId, csrfToken, onPlanChanged }: {
  source: ServiceEvent;
  linked: ServiceEvent[];
  formatTime: (event: ServiceEvent) => string;
  canManage: boolean;
  departmentId: string;
  csrfToken: string;
  onPlanChanged: UpdatePlan;
}) {
  const items = (source.timePlan ?? []).filter(item => item.agendaItemId);
  const pendingWrite = useRef<AbortController>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => pendingWrite.current?.abort(), []);

  async function updateVisibility(eventId: string, itemId: string, hidden: boolean) {
    if (pendingWrite.current) return;
    const controller = new AbortController();
    pendingWrite.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await writeAgendaItemVisibility({
        targetId: eventId, sourceId: source.id, itemId, hidden, departmentId, csrfToken, signal: controller.signal,
      });
      const data = await response.json() as { sourceId?: string; timePlan?: ServicePlanItem[]; error?: string };
      if (!response.ok || data.sourceId !== source.id || !Array.isArray(data.timePlan)) throw new Error(data.error);
      if (!controller.signal.aborted) onPlanChanged(eventId, source.id, data.timePlan);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error && cause.message ? cause.message : translate("events.sharedAgendaVisibilityFailed"));
      }
    } finally {
      pendingWrite.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const columns = [source, ...linked].map(event => {
    const plan = event.timePlan ?? [];
    const scheduled = event.isAllDay ? null : scheduleServicePlan(plan, event.startTime);
    const headingDurations = servicePlanHeadingDurations(plan);
    const byId = new Map(plan.flatMap((item, index) => {
      if (!item.agendaItemId) return [];
      if (item.isSectionHeading) return [[item.agendaItemId, formatHeadingDuration(headingDurations.get(index) ?? 0)] as const];
      const slot = scheduled?.[index];
      const time = slot?.startTime ?? item.startTime;
      const offset = slot?.dayOffset ?? 0;
      const text = time && offset ? time + " (" + (offset > 0 ? "+" : "") + offset + ")" : time;
      return [[item.agendaItemId, text] as const];
    }));
    return { event, byId };
  });
  return <details>
    <summary>{translate("events.sharedAgendaTimetable")}</summary>
    <div className="table-scroll">
      <table className="people-table" aria-label={translate("events.sharedAgendaTimetable")}>
        <thead><tr><th scope="col">{translate("events.timePlan")}</th>{columns.map(({ event }) => (
          <th scope="col" key={event.id}>{event.title} · {formatTime(event)}</th>
        ))}</tr></thead>
        <tbody>{items.map(item => <tr key={item.agendaItemId} className={item.isSectionHeading ? "event-agenda-table-section" : undefined}>
          <th scope="row">{item.title}</th>
          {columns.map(({ event, byId }) => {
            const key = item.agendaItemId!;
            const visible = byId.has(key);
            const value = visible ? byId.get(key) ?? translate("events.sharedAgendaNoTime") : translate("events.sharedAgendaItemHidden");
            const editable = canManage && csrfToken && event.id !== source.id && !source.agendaStatus?.locked &&
              !event.agendaStatus?.locked && !event.importedFrom && !event.seriesId;
            const action = translate(visible ? "events.sharedAgendaHideForService" : "events.sharedAgendaShowForService")
              .replace("{item}", () => item.title).replace("{event}", () => event.title);
            return <td key={event.id}>{editable
              ? <button type="button" className="button button-secondary" title={action} aria-label={action} disabled={busy}
                  onClick={() => void updateVisibility(event.id, key, visible)}>{value}</button>
              : value}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {error && <p role="alert">{error}</p>}
  </details>;
}

export function SharedEventAgenda({ target, events, canManage, departmentId, csrfToken, formatTime, onChanged, onPlanChanged }: {
  target: ServiceEvent; events: ServiceEvent[]; canManage: boolean; departmentId: string; csrfToken: string;
  formatTime: (event: ServiceEvent) => string; onChanged: () => void; onPlanChanged: UpdatePlan;
}) {
  const [selected, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = target.sharedAgendaSourceId;
  const source = current ? events.find(event => event.id === current && !event.cancelledAt) : target;
  const linked = source ? events.filter(event => !event.cancelledAt && event.sharedAgendaSourceId === source.id)
    .map(event => event.id === target.id ? target : event)
    .sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.title.localeCompare(b.title)) : [];
  const showTimetable = source?.timePlan?.some(item => item.agendaItemId) && linked.length > 0;
  const canChange = canManage && !target.cancelledAt && !target.importedFrom && !target.seriesId;
  const sources = canChange && !current && !events.some((event) => event.sharedAgendaSourceId === target.id)
    ? events.filter((event) => event.id !== target.id && !event.cancelledAt && !event.importedFrom && !event.seriesId
      && !event.sharedAgendaSourceId && event.eventDate === target.eventDate && Boolean(event.isAllDay) === Boolean(target.isAllDay) && event.timePlan?.length)
    : [];
  if (!current && !sources.length && !linked.length) return null;

  async function update(sourceId: string | null) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/events/" + target.id + "/shared-agenda", {
        method: "PUT", headers: { "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ sourceId, expectedSourceId: current ?? null }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        setError(result.error ?? translate("events.sharedAgendaFailed"));
      } else {
        onChanged();
      }
    } catch {
      setError(translate("events.sharedAgendaFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <section className="event-details-section">
    <h3>{translate("events.sharedAgenda")}</h3>
    {current ? <>
      <p>{translate("events.sharedAgendaSource").replace("{event}", source?.title ?? translate("events.sharedAgenda"))}</p>
      {canChange && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void update(null)}>
        {translate("events.sharedAgendaUnlink")}
      </button>}
      {canChange && csrfToken && !showTimetable && <AgendaItemVisibility key={current} targetId={target.id} sourceId={current}
        departmentId={departmentId} csrfToken={csrfToken} locked={Boolean(target.agendaStatus?.locked)}
        onPlanChanged={plan => onPlanChanged(target.id, current, plan)} />}
    </> : sources.length > 0 && <>
      <label>{translate("events.sharedAgendaChoose")}<select value={selected} disabled={busy} onChange={(event) => select(event.target.value)}>
        <option value="">{translate("events.copyAgendaChoose")}</option>
        {sources.map((event) => <option key={event.id} value={event.id}>{event.title} · {formatTime(event)}</option>)}
      </select></label>
      <p>{translate("events.sharedAgendaLinkHelp")}</p>
      <button type="button" className="button button-secondary" disabled={busy || !sources.some((event) => event.id === selected)}
        onClick={() => void update(selected)}>{translate("events.sharedAgendaLink")}</button>
    </>}
    {source && showTimetable && <SharedAgendaTimetable key={source.id} source={source} linked={linked} formatTime={formatTime}
      canManage={canManage} departmentId={departmentId} csrfToken={csrfToken} onPlanChanged={onPlanChanged} />}
    {error && <p role="alert">{error}</p>}
  </section>;
}
