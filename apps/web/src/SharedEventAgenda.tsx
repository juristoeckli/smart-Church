import { useState } from "react";
import { scheduleServicePlan, type ServiceEvent, type ServicePlanItem } from "@smart-church/contracts";
import { AgendaItemVisibility } from "./AgendaItemVisibility";
import { translate } from "./i18n";

function SharedAgendaTimetable({ source, linked, formatTime }: {
  source: ServiceEvent;
  linked: ServiceEvent[];
  formatTime: (event: ServiceEvent) => string;
}) {
  const items = (source.timePlan ?? []).filter(item => item.agendaItemId);
  if (!items.length || !linked.length) return null;
  const columns = [source, ...linked].map(event => {
    const plan = event.timePlan ?? [];
    const scheduled = event.isAllDay ? null : scheduleServicePlan(plan, event.startTime);
    const byId = new Map(plan.flatMap((item, index) => {
      if (!item.agendaItemId) return [];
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
        <tbody>{items.map(item => <tr key={item.agendaItemId}>
          <th scope="row">{item.title}</th>
          {columns.map(({ event, byId }) => {
            const key = item.agendaItemId!;
            return <td key={event.id}>{byId.has(key)
              ? byId.get(key) ?? translate("events.sharedAgendaNoTime")
              : translate("events.sharedAgendaItemHidden")}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

export function SharedEventAgenda({ target, events, canManage, departmentId, csrfToken, formatTime, onChanged, onPlanChanged }: {
  target: ServiceEvent; events: ServiceEvent[]; canManage: boolean; departmentId: string; csrfToken: string;
  formatTime: (event: ServiceEvent) => string; onChanged: () => void; onPlanChanged: (plan: ServicePlanItem[]) => void;
}) {
  const [selected, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = target.sharedAgendaSourceId;
  const source = current ? events.find(event => event.id === current && !event.cancelledAt) : target;
  const linked = source ? events.filter(event => !event.cancelledAt && event.sharedAgendaSourceId === source.id)
    .map(event => event.id === target.id ? target : event)
    .sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.title.localeCompare(b.title)) : [];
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
      {canChange && <AgendaItemVisibility key={current} targetId={target.id} sourceId={current}
        departmentId={departmentId} csrfToken={csrfToken} locked={Boolean(target.agendaStatus?.locked)} onPlanChanged={onPlanChanged} />}
    </> : sources.length > 0 && <>
      <label>{translate("events.sharedAgendaChoose")}<select value={selected} disabled={busy} onChange={(event) => select(event.target.value)}>
        <option value="">{translate("events.copyAgendaChoose")}</option>
        {sources.map((event) => <option key={event.id} value={event.id}>{event.title} · {formatTime(event)}</option>)}
      </select></label>
      <p>{translate("events.sharedAgendaLinkHelp")}</p>
      <button type="button" className="button button-secondary" disabled={busy || !sources.some((event) => event.id === selected)}
        onClick={() => void update(selected)}>{translate("events.sharedAgendaLink")}</button>
    </>}
    {source && <SharedAgendaTimetable source={source} linked={linked} formatTime={formatTime} />}
    {error && <p role="alert">{error}</p>}
  </section>;
}
