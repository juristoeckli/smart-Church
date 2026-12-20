import { useState } from "react";
import type { ServiceEvent, ServicePlanItem } from "@smart-church/contracts";
import { unavailableArrangementLabels } from "./service-plan-song-details";
import { getActiveLanguage, translate } from "./i18n";
import { withoutSourceOffsets } from "./ServicePlanTimingBoundary";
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

export function insertAgendaItems(draft: ServicePlanItem[], selected: ServicePlanItem[], at: number) {
  if (!selected.length || draft.length + selected.length > 100 || !Number.isInteger(at) || at < 0 || at > draft.length) return;
  const timing = draft[at - 1]?.timing ?? draft[0]?.timing;
  const additions = selected.map(({ timing: _timing, startTime, ...item }) =>
    timing ? { ...item, timing } : { ...item, ...(startTime ? { startTime } : {}) });
  return withoutSourceOffsets([...draft.slice(0, at), ...additions, ...draft.slice(at)]);
}

export function CopyEventAgenda({ events, targetId, date, today, formatTime, onCopy, draft = [], templateId = "" }: {
  draft?: ServicePlanItem[];
  templateId?: string;
  events: readonly ServiceEvent[]; targetId?: string; date: string; today: string; formatTime: (event: ServiceEvent) => string;
  onCopy: (plan: ServicePlanItem[], templateId: string) => void;
}) {
  const [sourceId, setSourceId] = useState("");
  const [history, setHistory] = useState<{
    before: ServicePlanItem[]; after: ServicePlanItem[]; template: string; undone: boolean;
  }>();
  const canRestore = history && (history.undone
    ? draft === history.before && templateId === history.template
    : draft === history.after && !templateId);
  function copy(plan: ServicePlanItem[]) {
    setHistory({ before: draft, after: plan, template: templateId, undone: false });
    onCopy(plan, "");
  }
  const [undo, redo] = {
    en: ["Undo agenda copy", "Redo agenda copy"],
    de: ["Kopieren rückgängig machen", "Kopieren wiederholen"],
    fr: ["Annuler la copie du programme", "Rétablir la copie du programme"],
    it: ["Annulla copia del programma", "Ripeti copia del programma"],
  }[getActiveLanguage()];

  const { sameDay, recent } = eventAgendaSources(events, targetId, date, today);
  const source = sameDay.find(({ id }) => id === sourceId) ?? recent.find(({ id }) => id === sourceId);
  if (!sameDay.length && !recent.length && !canRestore) return null;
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
      items={copiedEventAgenda(source.timePlan)} draft={draft} onCopy={copy} />}
    {history && canRestore && <div className="form-actions">
      {!history.undone && <p role="status">{translate("events.copyAgendaDone")}</p>}
      <button type="button" className="button button-secondary" onClick={() => {
        if (history.undone) onCopy(history.after, "");
        else onCopy(history.before, history.template);
        setHistory({ ...history, undone: !history.undone });
      }}>{history.undone ? redo : undo}</button>
    </div>}
    <p>{translate("events.copyAgendaHelp")}</p>
  </div>;
}

function AgendaSelection({ items, draft, onCopy }: { draft: ServicePlanItem[]; items: ServicePlanItem[]; onCopy: (plan: ServicePlanItem[]) => void }) {
  const [position, setPosition] = useState("end");
  const [insert, after, beginning, end, limit, timingHelp] = {
    en: ["Insert selected items", "Insert after", "At the beginning", "At the end", "Maximum 100 items", "Inserted items follow the draft’s timing."],
    de: ["Auswahl einfügen", "Einfügen nach", "Am Anfang", "Am Ende", "Maximal 100 Punkte", "Eingefügte Punkte folgen der Zeitplanung des Entwurfs."],
    fr: ["Insérer la sélection", "Insérer après", "Au début", "À la fin", "100 éléments maximum", "Les éléments insérés suivent les horaires du brouillon."],
    it: ["Inserisci selezione", "Inserisci dopo", "All’inizio", "Alla fine", "Massimo 100 voci", "Le voci inserite seguono gli orari della bozza."],
  }[getActiveLanguage()];
  const [omitted, setOmitted] = useState(new Set<number>());
  const [choose, all, none, help] = {
    en: ["Choose agenda items", "Select all", "Clear selection", "Notes and staff assignments stay with the original event."],
    de: ["Programmpunkte auswählen", "Alle auswählen", "Auswahl aufheben", "Notizen und Diensteinteilungen bleiben beim ursprünglichen Anlass."],
    fr: ["Choisir les éléments", "Tout sélectionner", "Tout désélectionner", "Les notes et les affectations restent dans l’événement d’origine."],
    it: ["Scegli le voci", "Seleziona tutto", "Deseleziona tutto", "Le note e le assegnazioni restano nell’evento originale."],
  }[getActiveLanguage()];
  const selected = items.filter((_, index) => !omitted.has(index));
  const at = position === "end" ? draft.length : Number(position);
  const merged = insertAgendaItems(draft, selected, at);
  const unavailable = selected.filter(item => item.arrangementUnavailable).length;
  function change(next: Set<number>) {
    setOmitted(next);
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
    {draft.length > 0 && <>
      <label>{after}<select value={at > draft.length ? "" : position} onChange={e => setPosition(e.target.value)}>
        {at > draft.length && <option value="" disabled>—</option>}
        <option value="0">{beginning}</option>
        {draft.map((item, index) => <option key={index} value={index + 1} data-no-translate>
          {index + 1} · {item.songRestricted ? "—" : item.title}
        </option>)}
        <option value="end">{end}</option>
      </select></label>
      <small>{timingHelp}</small>
      {draft.length + selected.length > 100 && <small role="alert">{limit} ({draft.length + selected.length}/100)</small>}
      <button className="button button-secondary" type="button" disabled={!merged}
        onClick={() => { if (merged) onCopy(merged); }}>{insert} ({selected.length})</button>
    </>}
    <button className="button button-secondary" type="button" disabled={!selected.length || selected.length > 100} onClick={() => {
      onCopy(selected);
    }}>{translate("events.copyAgendaDraft")}</button>
  </div>;
}
