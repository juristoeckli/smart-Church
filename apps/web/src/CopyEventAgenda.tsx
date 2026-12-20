import { useState } from "react";
import type { ServiceEvent, ServicePlanItem } from "@smart-church/contracts";
import { unavailableArrangementLabels } from "./service-plan-song-details";
import { getActiveLanguage, translate } from "./i18n";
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
    .map(({ title, section, startTime, durationMinutes, songId, arrangementId, arrangementUnavailable, timing, isSectionHeading, sectionDurationSeconds }) =>
      isSectionHeading ? { title, timing, isSectionHeading, sectionDurationSeconds }
        : { title, section, ...(timing ? {} : { startTime }), durationMinutes, songId, timing,
            ...(arrangementUnavailable && songId ? { arrangementUnavailable: true as const } : { arrangementId }) });
}

export function CopyEventAgenda({ events, targetId, date, today, formatTime, onCopy }: {
  events: readonly ServiceEvent[]; targetId?: string; date: string; today: string; formatTime: (event: ServiceEvent) => string;
  onCopy: (plan: ServicePlanItem[]) => void;
}) {
  const [sourceId, setSourceId] = useState("");

  const { sameDay, recent } = eventAgendaSources(events, targetId, date, today);
  const source = sameDay.find(({ id }) => id === sourceId) ?? recent.find(({ id }) => id === sourceId);
  if (!sameDay.length && !recent.length) return null;
  const options = (sources: ServiceEvent[]) => sources.map(event => <option key={event.id} value={event.id}>
    {formatUserDate(event.eventDate)} · {event.title}{event.agendaTitle ? " · " + event.agendaTitle : ""} · {formatTime(event)}
  </option>);
  return <div className="service-agenda-copy">
    <label>{translate("events.copyAgendaFrom")}<select value={source?.id ?? ""} onChange={(event) => {
      setSourceId(event.target.value);

    }}>
      <option value="">{translate("events.copyAgendaChoose")}</option>
      {sameDay.length > 0 && <optgroup label={translate("events.copyAgendaSameDay")}>{options(sameDay)}</optgroup>}
      {recent.length > 0 && <optgroup label={translate("events.copyAgendaRecent")}>{options(recent)}</optgroup>}
    </select></label>
    {source?.timePlan && <AgendaSelection key={JSON.stringify([source.id, copiedEventAgenda(source.timePlan)])}
      items={copiedEventAgenda(source.timePlan)} onCopy={onCopy} />}
    <p>{translate("events.copyAgendaHelp")}</p>
  </div>;
}

function AgendaSelection({ items, onCopy }: { items: ServicePlanItem[]; onCopy: (plan: ServicePlanItem[]) => void }) {
  const [omitted, setOmitted] = useState(new Set<number>());
  const [copied, setCopied] = useState(false);
  const [choose, all, none, help] = {
    en: ["Choose agenda items", "Select all", "Clear selection", "Notes and staff assignments stay with the original event."],
    de: ["Programmpunkte auswählen", "Alle auswählen", "Auswahl aufheben", "Notizen und Diensteinteilungen bleiben beim ursprünglichen Anlass."],
    fr: ["Choisir les éléments", "Tout sélectionner", "Tout désélectionner", "Les notes et les affectations restent dans l’événement d’origine."],
    it: ["Scegli le voci", "Seleziona tutto", "Deseleziona tutto", "Le note e le assegnazioni restano nell’evento originale."],
  }[getActiveLanguage()];
  const selected = items.filter((_, index) => !omitted.has(index));
  const unavailable = selected.filter(item => item.arrangementUnavailable).length;
  function change(next: Set<number>) {
    setOmitted(next);
    setCopied(false);
  }
  return <div className="stack">
    <details>
      <summary>{choose} ({selected.length}/{items.length})</summary>
      <button type="button" className="button button-quiet" onClick={() => change(new Set())}>{all}</button>
      <button type="button" className="button button-quiet" onClick={() => change(new Set(items.keys()))}>{none}</button>
      <ol>{items.map((item, index) => <li key={index}>
        <label><input type="checkbox" checked={!omitted.has(index)} onChange={event => {
          const next = new Set(omitted);
          if (event.target.checked) next.delete(index);
          else next.add(index);
          change(next);
        }} /> <span data-no-translate>{item.isSectionHeading ? <strong>{item.title}</strong> : item.title}</span>
          {item.startTime && " · " + item.startTime}
          {item.durationMinutes != null && " · " + item.durationMinutes + " min"}
          {item.arrangementUnavailable && " · " + unavailableArrangementLabels[getActiveLanguage()]}
        </label>
      </li>)}</ol>
    </details>
    <small>{help}</small>
    {unavailable > 0 && <p role="status">{unavailableArrangementLabels[getActiveLanguage()]} ({unavailable})</p>}
    <button className="button button-secondary" type="button" disabled={!selected.length} onClick={() => {
      onCopy(selected);
      setCopied(true);
    }}>{translate("events.copyAgendaDraft")}</button>
    {copied && <p role="status">{translate("events.copyAgendaDone")}</p>}
  </div>;
}
