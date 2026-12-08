import { useState } from "react";
import type { ServiceEvent, ServicePlanItem } from "@smart-church/contracts";
import { translate } from "./i18n";
import { formatUserDate } from "./date-format";

const recentAgendaLimit = 20;

export function eventAgendaSources(events: readonly ServiceEvent[], targetId: string | undefined, date: string, today: string) {
  const sources = events.filter(event => event.id !== targetId && !event.cancelledAt
    && event.timePlan?.some(item => !item.songRestricted && item.title.trim()));
  const sameDay = sources.filter(event => event.eventDate === date);
  const recent = sources.filter(event => event.eventDate !== date && event.eventDate <= today)
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.startTime.localeCompare(a.startTime) || a.id.localeCompare(b.id))
    .slice(0, recentAgendaLimit);
  return { sameDay, recent };
}

export function copiedEventAgenda(items: readonly ServicePlanItem[]): ServicePlanItem[] {
  return items.filter(item => !item.songRestricted && item.title.trim())
    .map(({ title, section, startTime, durationMinutes, songId, arrangementId, timing, isSectionHeading, sectionDurationSeconds }) =>
      isSectionHeading ? { title, timing, isSectionHeading, sectionDurationSeconds }
        : { title, section, ...(timing ? {} : { startTime }), durationMinutes, songId, arrangementId, timing });
}

export function CopyEventAgenda({ events, targetId, date, today, formatTime, onCopy }: {
  events: readonly ServiceEvent[]; targetId?: string; date: string; today: string; formatTime: (event: ServiceEvent) => string;
  onCopy: (plan: ServicePlanItem[]) => void;
}) {
  const [sourceId, setSourceId] = useState("");
  const [copied, setCopied] = useState(false);
  const { sameDay, recent } = eventAgendaSources(events, targetId, date, today);
  const source = sameDay.find(({ id }) => id === sourceId) ?? recent.find(({ id }) => id === sourceId);
  if (!sameDay.length && !recent.length) return null;
  const options = (sources: ServiceEvent[]) => sources.map(event => <option key={event.id} value={event.id}>
    {formatUserDate(event.eventDate)} · {event.title}{event.agendaTitle ? " · " + event.agendaTitle : ""} · {formatTime(event)}
  </option>);
  return <div className="service-agenda-copy">
    <label>{translate("events.copyAgendaFrom")}<select value={source?.id ?? ""} onChange={(event) => {
      setSourceId(event.target.value);
      setCopied(false);
    }}>
      <option value="">{translate("events.copyAgendaChoose")}</option>
      {sameDay.length > 0 && <optgroup label={translate("events.copyAgendaSameDay")}>{options(sameDay)}</optgroup>}
      {recent.length > 0 && <optgroup label={translate("events.copyAgendaRecent")}>{options(recent)}</optgroup>}
    </select></label>
    <button className="button button-secondary" type="button" disabled={!source} onClick={() => {
      if (!source?.timePlan) return;
      onCopy(copiedEventAgenda(source.timePlan));
      setCopied(true);
    }}>{translate("events.copyAgendaDraft")}</button>
    <p>{translate("events.copyAgendaHelp")}</p>
    {copied && <p role="status">{translate("events.copyAgendaDone")}</p>}
  </div>;
}
