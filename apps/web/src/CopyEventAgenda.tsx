import { eventDescriptionPlainText, liveSegments, isZeroDurationSong } from "@smart-church/contracts";
import { useState } from "react";
import { effectiveServicePlanRoles, roleKey } from "./service-plan-responsibility-ui";
import { templateRoster } from "./service-plan-template";
import { serviceTemplateLabel } from "./service-plan-template-metadata";
import type { ServiceEvent, ServicePlanItem, ServicePlanTemplate, ServicePosition } from "@smart-church/contracts";
import { unavailableArrangementLabels } from "./service-plan-song-details";
import { getActiveLanguage, translate } from "./i18n";
import { servicePlanBeforeCount, withoutSourceOffsets } from "./ServicePlanTimingBoundary";
import { formatUserDate } from "./date-format";

const recentAgendaLimit = 20;

export type TemplateChoices = { mappedPlan?: ServicePlanItem[]; keepPositions: boolean; useDefaults: boolean; usePositions: boolean; usePlan: boolean };

function useTemplateRoleLinks(planItems: ServicePlanItem[], next: ServicePosition[]) {
  const [links, setLinks] = useState(new Map<string, string>());
  const targets = new Map(next.map(slot => slot.name.trim()).filter(Boolean).map(name => [roleKey(name), name]));
  const missing = new Map(planItems.filter(item => !item.songRestricted && !item.isSectionHeading)
    .flatMap(effectiveServicePlanRoles).filter(name => !targets.has(roleKey(name))).map(name => [roleKey(name), name]));
  function validLink(key: string) {
    const value = links.get(key);
    return value !== undefined && (value === "" || targets.get(roleKey(value)) === value);
  }
  const unresolved = [...missing.keys()].some(key => !validLink(key));
  const mappedPlan = missing.size && !unresolved ? planItems.map(item => {
    if (item.songRestricted || item.isSectionHeading) return item;
    const roles = effectiveServicePlanRoles(item);
    if (!roles.some(name => missing.has(roleKey(name)))) return item;
    const mapped = roles.map(name => targets.get(roleKey(name)) ?? links.get(roleKey(name)) ?? "").filter(Boolean);
    const names = [...new Set(mapped)];
    return { ...item, position: names.length === 1 ? names[0] : undefined,
      responsiblePositions: names.length ? names : undefined };
  }) : undefined;
  const [reviewRoles, chooseRole, unassigned, skipMissing] = {
    en: ["Roles missing from this event", "Choose a role", "Leave unassigned", "Leave remaining roles unassigned"],
    de: ["Fehlende Dienste", "Dienst wählen", "Nicht zuweisen", "Übrige Dienste nicht zuweisen"],
    fr: ["Rôles manquants", "Choisir un rôle", "Ne pas attribuer", "Ne pas attribuer les rôles restants"],
    it: ["Ruoli mancanti", "Scegli un ruolo", "Non assegnare", "Non assegnare i ruoli restanti"],
  }[getActiveLanguage()];
  const controls = missing.size > 0 && <fieldset className="template-role-links">
    <legend>{reviewRoles}</legend>
    {[...missing].map(([key, name]) => <label key={key}>
      <span data-no-translate>{name}</span>
      <select value={validLink(key) ? ":" + links.get(key) : "?"} onChange={e => {
        const value = e.currentTarget.value;
        const updated = new Map(links);
        if (value === "?") updated.delete(key);
        else updated.set(key, value.slice(1));
        setLinks(updated);
      }}>
        <option value="?">{chooseRole}</option>
        <option value=":">{unassigned}</option>
        {[...targets.values()].map(target => <option key={target} value={":" + target} data-no-translate>{target}</option>)}
      </select>
    </label>)}
    {unresolved && <button type="button" className="button button-quiet" onClick={() => {
      const updated = new Map(links);
      for (const key of missing.keys()) if (!validLink(key)) updated.set(key, "");
      setLinks(updated);
    }}>{skipMissing}</button>}
  </fieldset>;
  return { controls, mappedPlan, unresolved, resetLinks: () => setLinks(new Map()) };
}

type TemplateQualifications = readonly { id: string; name: string; category: string; active: boolean }[];

function templateSlotLabel(slot: ServicePosition, qualifications: TemplateQualifications) {
  const [requirements, locked, unavailable] = {
    en: ["Required qualifications", "Swaps disabled", "Unavailable"],
    de: ["Erforderliche Qualifikationen", "Tausch deaktiviert", "Nicht verfügbar"],
    fr: ["Qualifications requises", "Échanges désactivés", "Indisponible"],
    it: ["Qualifiche richieste", "Scambi disabilitati", "Non disponibile"],
  }[getActiveLanguage()];
  const names = slot.qualificationIds?.map(id => {
    const match = qualifications.find(entry => entry.id === id && entry.active);
    return match ? [match.category, match.name].filter(Boolean).join(" / ") : unavailable;
  });
  return [slot.category, slot.name, names?.length && requirements + " (" + names.length + ") " + names.join(", "),
    slot.swapAllowed === false && locked].filter(Boolean).join(" · ");
}

export function PlanTemplatePicker({ qualifications = [], allDay = false, templates, positions, editing, itemCount, locked, applied, onApply }: {
  qualifications?: TemplateQualifications;
  allDay?: boolean; templates: ServicePlanTemplate[]; positions: ServicePosition[]; editing: boolean; itemCount: number;
  locked: boolean; applied: string; onApply: (id: string, form: HTMLFormElement | null, choices?: TemplateChoices) => void;
}) {
  const [pending, setPending] = useState("");
  const [reviewedRevision, setReviewedRevision] = useState<string>();
  const [keepPositions, setKeepPositions] = useState(false);
  const [useDefaults, setUseDefaults] = useState(true);
  const [usePositions, setUsePositions] = useState(true);
  const [usePlan, setUsePlan] = useState(true);
  const [positionLabel, planLabel] = {
    en: ["Apply template positions", "Apply run sheet"],
    de: ["Dienste der Vorlage übernehmen", "Ablauf übernehmen"],
    fr: ["Appliquer les postes du modèle", "Appliquer le déroulement"],
    it: ["Applica incarichi del modello", "Applica scaletta"],
  }[getActiveLanguage()];
  const [keepLabel, removeLabel, defaultsLabel] = {
    en: ["Keep existing positions", "Positions to remove", "Apply event defaults"],
    de: ["Bestehende Dienste behalten", "Zu entfernende Dienste", "Veranstaltungsvorgaben übernehmen"],
    fr: ["Conserver les postes existants", "Postes à supprimer", "Appliquer les paramètres de l’événement"],
    it: ["Mantieni incarichi esistenti", "Incarichi da rimuovere", "Applica valori predefiniti dell’evento"],
  }[getActiveLanguage()];
  const template = !locked && templates.find(entry => entry.id === pending);
  const values = !editing && useDefaults && template ? template.eventDefaults : undefined;
  const fields = values ? [
    [translate("events.titleField"), values.title],
    [translate("events.typeField"), values.kind && translate(`events.kind.${values.kind}`)],
    [translate("events.locationBuilding"), values.location],
    [translate("events.startsAt"), !allDay && values.startTime],
    [translate("events.endsAt"), !allDay && values.endTime],
    [translate("events.descriptionField"), values.descriptionMarkdown ? eventDescriptionPlainText(values.descriptionMarkdown) : values.description],
  ] : [];
  const changed = Boolean(template && template.revision !== reviewedRevision);
  const [changedLabel, acknowledge, previewLabel] = {
    en: ["The template changed. Check the updated positions and run sheet before applying.", "Use this revision", "Review run sheet"],
    de: ["Die Vorlage wurde geändert. Prüfe die aktuellen Dienste und den Ablauf.", "Diese Version verwenden", "Ablauf prüfen"],
    fr: ["Le modèle a changé. Vérifiez les postes et le déroulement mis à jour.", "Utiliser cette version", "Vérifier le déroulement"],
    it: ["Il modello è cambiato. Verifica gli incarichi e la scaletta aggiornati.", "Usa questa versione", "Verifica scaletta"],
  }[getActiveLanguage()];
  const preserve = editing || itemCount > 0 || positions.some(row => row.contactId || row.guestAssigneeName?.trim());
  const canChoose = usePositions && !preserve && positions.length > 0 && template && template.positions.length > 0;
  const replace = canChoose && !keepPositions;
  const next = template && usePositions ? templateRoster(positions, template.positions, !replace) : positions;
  const { controls, mappedPlan, unresolved, resetLinks } = useTemplateRoleLinks(template && usePlan ? template.items : [], next);
  const additions = next.slice(replace ? 0 : positions.length);
  const [apply, cancel, roster, plan, unchanged, defaults, limit] = {
    en: ["Apply template", "Cancel", "Positions after applying", "Replace run sheet", "Keep run sheet", "Event defaults will also be applied.", "Too many positions"],
    de: ["Vorlage anwenden", "Abbrechen", "Dienste danach", "Ablauf ersetzen", "Ablauf behalten", "Auch die Veranstaltungsvorgaben werden übernommen.", "Zu viele Dienste"],
    fr: ["Appliquer le modèle", "Annuler", "Postes après application", "Remplacer le déroulement", "Conserver le déroulement", "Les paramètres du modèle seront aussi appliqués.", "Trop de postes"],
    it: ["Applica modello", "Annulla", "Incarichi dopo la modifica", "Sostituisci scaletta", "Mantieni scaletta", "Verranno applicati anche i valori predefiniti.", "Troppi incarichi"],
  }[getActiveLanguage()];
  return <div className="event-plan-template-select">
    <label>{translate("events.planTemplate")}<select disabled={locked} value={template ? pending : applied}
      onChange={e => { resetLinks(); setKeepPositions(false); setUseDefaults(true); setUsePositions(true); setUsePlan(true); setReviewedRevision(templates.find(entry => entry.id === e.target.value)?.revision); setPending(e.target.value); if (!e.target.value && !pending) onApply("", e.currentTarget.form); }}>
      <option value="">{translate("events.chooseTemplate")}</option>
      {templates.map(entry => <option key={entry.id} value={entry.id}>{serviceTemplateLabel(entry)}</option>)}
    </select></label>
    {locked ? <small>Reopen and unlock the service plan before applying a template.</small> : template && <>
      {template.positions.length > 0 && <label><input type="checkbox" className="template-use-positions" checked={usePositions}
        onChange={e => setUsePositions(e.currentTarget.checked)} /> {positionLabel}</label>}
      {template.items.length > 0 && <label><input type="checkbox" className="template-use-plan" checked={usePlan}
        onChange={e => setUsePlan(e.currentTarget.checked)} /> {planLabel}</label>}
      {canChoose && <label><input type="checkbox" className="template-keep-positions" checked={keepPositions}
        onChange={e => setKeepPositions(e.currentTarget.checked)} /> {keepLabel}</label>}
      {!editing && template.eventDefaults && <label><input type="checkbox" className="template-use-defaults" checked={useDefaults}
        onChange={e => setUseDefaults(e.currentTarget.checked)} /> {defaultsLabel}</label>}
      <div role="status">
        {replace && <><strong>{removeLabel}</strong><ul>{positions.map((slot, i) =>
          <li key={i} data-no-translate>− #{i + 1} {[slot.category, slot.name].filter(Boolean).join(" · ")}</li>)}</ul></>}
        <strong>{roster} · {next.length} / 40</strong>
        {next.length > 40 && <p>{limit}</p>}
        {additions.length > 0 && <ul>{additions.map((slot, i) => <li key={i} data-no-translate>
          + #{next.length - additions.length + i + 1} {templateSlotLabel(slot, qualifications)}
        </li>)}</ul>}
        <p>{usePlan && template.items.length ? plan + " · " + itemCount + " → " + template.items.length : unchanged}</p>
        {values && <><p>{defaults}</p>
          <dl className="template-defaults-preview">{fields.map(([label, value], index) => value &&
            <div key={index}><dt>{label}</dt><dd data-no-translate>{value}</dd></div>)}</dl>
        </>}
      </div>
        {usePlan && template.items.length > 0 && <details key={template.id + ":" + template.revision} open={changed || undefined}>
          <summary>{previewLabel} ({template.items.length})</summary>
          <ol>{(mappedPlan ?? template.items).map((item, index) => <li key={index} data-no-translate>
            {item.songRestricted ? "—" : [item.startTime, item.title,
              item.durationMinutes != null && item.durationMinutes + " min",
              ...effectiveServicePlanRoles(item)].filter(Boolean).join(" · ")}
          </li>)}</ol>
        </details>}
      <div className="form-actions">
        {!changed && controls}
        {changed && <div role="alert">{changedLabel}
          <button type="button" className="button button-secondary"
            onClick={() => { resetLinks(); setReviewedRevision(template.revision); }}>{acknowledge}</button>
        </div>}
        <button type="button" className="button button-secondary" disabled={changed || unresolved || next.length > 40 ||
            !(usePlan && template.items.length || usePositions && template.positions.length || !editing && useDefaults && template.eventDefaults)}
          onClick={e => { onApply(template.id, e.currentTarget.form, { mappedPlan, keepPositions: Boolean(canChoose && keepPositions), useDefaults, usePositions, usePlan }); setPending(""); }}>{apply}</button>
        <button type="button" className="button button-secondary" onClick={() => setPending("")}>{cancel}</button>
      </div>
    </>}
  </div>;
}

export function eventAgendaSources(events: readonly ServiceEvent[], targetId: string | undefined, date: string, today: string) {
  const sources = events.filter(event => event.id !== targetId && !event.cancelledAt
    && event.timePlan?.some(item => !item.songRestricted && item.title.trim()));
  const sameDay = sources.filter(event => event.eventDate === date);
  const recent = sources.filter(event => event.eventDate !== date && event.eventDate <= today)
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || (b.startTime ?? "").localeCompare(a.startTime ?? "") || a.id.localeCompare(b.id))
    .slice(0, recentAgendaLimit);
  return { sameDay, recent, sources };
}

export function copiedEventAgenda(items: readonly ServicePlanItem[]): ServicePlanItem[] {
  return items.filter(item => !item.songRestricted && item.title.trim())
    .map(({ title, section, startTime, durationMinutes, songId, arrangementId, arrangementUnavailable, timing, isSectionHeading, sectionDurationSeconds }) =>
      isSectionHeading ? { title, timing, isSectionHeading, sectionDurationSeconds }
        : { title, section, ...(timing ? {} : { startTime }), durationMinutes, songId, timing,
            ...(arrangementUnavailable && songId ? { arrangementUnavailable: true as const } : { arrangementId }) });
}

export function insertAgendaItems(draft: ServicePlanItem[], selected: ServicePlanItem[], at: number, before?: number) {
  if (!selected.length || draft.length + selected.length > 100 || !Number.isInteger(at) || at < 0 || at > draft.length) return;
  const boundary = servicePlanBeforeCount(draft);
  if (before !== undefined && (boundary !== at || !Number.isInteger(before) || before < 0 || before > selected.length)) return;
  const count = before ?? (boundary !== null && at > 0 && at <= boundary ? selected.length : 0);
  const additions = selected.map(({ timing: _timing, startTime, ...item }, index): ServicePlanItem =>
    boundary !== null ? { ...item, timing: index < count ? "before-service" : "service" }
      : { ...item, ...(startTime ? { startTime } : {}) });
  return withoutSourceOffsets([...draft.slice(0, at), ...additions, ...draft.slice(at)]);
}

type AgendaClock = { startTime: string; endTime?: string | null };

function clockMinute(value?: string | null) {
  return value && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : undefined;
}

function absoluteMinute(time: number, start: number, end: number | undefined) {
  return end !== undefined && end < start && time <= end ? time + 1440 : time;
}

export function shiftedAgendaTimes(items: ServicePlanItem[], source?: AgendaClock, destination?: AgendaClock) {
  const start = clockMinute(source?.startTime);
  const target = clockMinute(destination?.startTime);
  if (start === undefined || target === undefined || !items.some(item => item.startTime && !item.timing)) return;
  const end = clockMinute(source?.endTime);
  const finish = clockMinute(destination?.endTime);
  const invalid = new Set<number>();
  const shifted = items.map((item, index) => {
    const time = clockMinute(item.startTime);
    if (time === undefined || item.timing || item.isSectionHeading) return item;
    const minute = absoluteMinute(time, start, end) - start + target;
    const clock = ((minute % 1440) + 1440) % 1440;
    if (absoluteMinute(clock, target, finish) !== minute) invalid.add(index);
    const startTime = String(Math.floor(clock / 60)).padStart(2, "0") + ":" + String(clock % 60).padStart(2, "0");
    return { ...item, startTime };
  });
  if (!invalid.size && target === start) return;
  return { shifted, invalid };
}

function EventAgendaMapping({ source, targets, draft, onCopy, from, to }: {
  from?: AgendaClock; to?: AgendaClock;
  source: ServicePlanItem[]; targets: string[]; draft: ServicePlanItem[]; onCopy: (items: ServicePlanItem[]) => void;
}) {
  const [mapping, setMapping] = useState(new Map<string, string>());
  const [heading, skip, match, clear] = {
    en: ["Link roles to this event", "Skip role", "Match identical names", "Clear role links"],
    de: ["Dienste mit diesem Anlass verknüpfen", "Dienst überspringen", "Gleiche Namen zuordnen", "Zuordnungen löschen"],
    fr: ["Associer les rôles à cet événement", "Ignorer ce rôle", "Associer les noms identiques", "Effacer les associations"],
    it: ["Collega i ruoli a questo evento", "Ignora ruolo", "Abbina nomi identici", "Cancella collegamenti"],
  }[getActiveLanguage()];
  const sourceRoles = source.filter(item => !item.songRestricted && !item.isSectionHeading && item.title.trim())
    .map(item => effectiveServicePlanRoles(item));
  const roles = new Map(sourceRoles.flat().map(name => [roleKey(name), name]));
  const matches = new Map(targets.map(name => [roleKey(name), name]));
  const unmatched = [...roles].filter(([key, name]) => !matches.has(key) && !mapping.has(key) && name.length <= 80);
  const items = source.flatMap(original => {
    const [item] = copiedEventAgenda([original]);
    if (!item) return [];
    if (item.isSectionHeading) return [item];
    const names = new Set<string>();
    for (const name of effectiveServicePlanRoles(original)) {
      const selected = mapping.get(roleKey(name));
      if (selected && (targets.includes(selected) || selected === roles.get(roleKey(name)))) names.add(selected);
    }
    if (!names.size) return [item];
    const responsiblePositions = [...names];
    return [{ ...item, responsiblePositions, ...(names.size === 1 ? { position: responsiblePositions[0] } : {}) }];
  });
  return <>
    {roles.size > 0 && <details className="agenda-role-mapping">
      <summary>{heading} ({mapping.size}/{roles.size})</summary>
      <button type="button" className="button button-quiet" disabled={![...roles.keys()].some(key => matches.has(key) && !mapping.has(key))}
        onClick={() => {
          const next = new Map(mapping);
          for (const key of roles.keys()) {
            const target = matches.get(key);
            if (target && !next.has(key)) next.set(key, target);
          }
          setMapping(next);
        }}>{match}</button>
      {unmatched.length > 0 && <button type="button" className="button button-quiet"
        onClick={() => setMapping(new Map([...mapping, ...unmatched]))}>
        {({ en: "Keep unmatched roles for review", de: "Nicht zugeordnete Dienste zur Prüfung behalten",
          fr: "Conserver les rôles sans correspondance pour vérification", it: "Mantieni i ruoli senza corrispondenza per la verifica" })[getActiveLanguage()]} ({unmatched.length})
      </button>}
      <button type="button" className="button button-quiet" disabled={!mapping.size} onClick={() => setMapping(new Map())}>{clear}</button>
      {[...roles].map(([key, name]) => <label key={key}>
        <span data-no-translate>{name}</span>
        <select value={mapping.get(key) ?? ""} onChange={event => {
          const next = new Map(mapping);
          if (event.target.value) next.set(key, event.target.value);
          else next.delete(key);
          setMapping(next);
        }}>
          <option value="">{skip}</option>
          {!matches.has(key) && name.length <= 80 && <option value={name}>
            {({ en: "Keep for staffing review", de: "Für die Dienstplanung behalten", fr: "Conserver pour la planification", it: "Mantieni per la pianificazione" })[getActiveLanguage()]} · {name}
          </option>}
          {targets.map(target => <option key={target} value={target} data-no-translate>{target}</option>)}
        </select>
      </label>)}
    </details>}
    <AgendaSelection items={items} draft={draft} onCopy={onCopy} from={from} to={to} />
  </>;
}

export function CopyEventAgenda({ events, positions = [], destination, targetId, date, today, formatTime, onCopy, draft = [], templateId = "" }: {
  destination?: AgendaClock;
  positions?: ServicePosition[];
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

  const [browse, setBrowse] = useState(false);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const { sameDay, recent, sources } = eventAgendaSources(events, targetId, date, today);
  if (!sources.length && !canRestore) return null;
  const [search, shortcuts, prompt, start, end, invalid, noMatch] = {
    en: ["Search all run sheets", "Show recent services", "Event, run sheet, item or role", "From", "Through", "End date must be on or after the start date.", "No matching run sheets"],
    de: ["Alle Ablaufpläne durchsuchen", "Letzte Anlässe anzeigen", "Anlass, Ablaufplan, Punkt oder Dienst", "Von", "Bis", "Das Enddatum darf nicht vor dem Startdatum liegen.", "Keine passenden Ablaufpläne"],
    fr: ["Rechercher tous les déroulements", "Afficher les événements récents", "Événement, déroulement, élément ou rôle", "Du", "Au", "La fin doit suivre ou égaler le début.", "Aucun déroulement trouvé"],
    it: ["Cerca in tutte le scalette", "Mostra eventi recenti", "Evento, scaletta, voce o ruolo", "Dal", "Al", "La fine non può precedere l’inizio.", "Nessuna scaletta trovata"],
  }[getActiveLanguage()];
  const searching = browse || (!sameDay.length && !recent.length);
  const terms = roleKey(query).split(/\s+/).filter(Boolean);
  const invalidDates = Boolean(from && until && until < from);
  const results = searching ? sources.filter(event => {
    if (invalidDates || (from && event.eventDate < from) || (until && event.eventDate > until)) return false;
    if (!terms.length) return true;
    const text = roleKey([event.title, event.agendaTitle, event.eventDate, formatUserDate(event.eventDate),
      ...(event.timePlan ?? []).flatMap(item => item.songRestricted || !item.title.trim()
        ? [] : [item.title, item.section, ...effectiveServicePlanRoles(item)])].join(" "));
    return terms.every(term => text.includes(term));
  }).sort((a, b) => b.eventDate.localeCompare(a.eventDate) || (b.startTime ?? "").localeCompare(a.startTime ?? "")
    || a.title.localeCompare(b.title)) : [...sameDay, ...recent];
  const source = results.find(event => event.id === sourceId);
  const targets = [...new Map(positions.map(({ name }) => name.trim()).filter(name => name && name.length <= 80)
    .map(name => [roleKey(name), name])).values()];
  const options = (sources: ServiceEvent[]) => sources.map(event => <option key={event.id} value={event.id}>
    {formatUserDate(event.eventDate)} · {event.title}{event.agendaTitle ? " · " + event.agendaTitle : ""} · {formatTime(event)}
  </option>);
  return <div className="service-agenda-copy">
    {(sameDay.length > 0 || recent.length > 0) && <button type="button" className="button button-quiet"
      aria-expanded={searching} onClick={() => { setBrowse(!browse); setSourceId(""); }}>
      {searching ? shortcuts : search}
    </button>}
    {searching && <div className="agenda-source-search">
      <label>{prompt}<input type="search" value={query} onChange={e => { setQuery(e.target.value); setSourceId(""); }} /></label>
      <div className="form-row">
        <label>{start}<input type="date" value={from} onChange={e => { setFrom(e.target.value); setSourceId(""); }} /></label>
        <label>{end}<input type="date" value={until} onChange={e => { setUntil(e.target.value); setSourceId(""); }} /></label>
      </div>
      <small role="status">{invalidDates ? invalid : results.length ? search + " (" + results.length + ")" : noMatch}</small>
    </div>}
    <label>{translate("events.copyAgendaFrom")}<select disabled={!results.length} value={source?.id ?? ""} onChange={(event) => {
      setSourceId(event.target.value);
    }}>
      <option value="">{translate("events.copyAgendaChoose")}</option>
      {searching && options(results)}
      {!searching && sameDay.length > 0 && <optgroup label={translate("events.copyAgendaSameDay")}>{options(sameDay)}</optgroup>}
      {!searching && recent.length > 0 && <optgroup label={translate("events.copyAgendaRecent")}>{options(recent)}</optgroup>}
    </select></label>
    {source?.timePlan && <EventAgendaMapping key={JSON.stringify([source.id, copiedEventAgenda(source.timePlan),
      source.timePlan.map(item => item.songRestricted ? [] : effectiveServicePlanRoles(item)), targets])}
      from={source.isAllDay ? undefined : source} to={destination}
      source={source.timePlan} targets={targets} draft={draft} onCopy={copy} />}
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

export function InsertTemplateItems({ qualifications = [], templates, draft, positions, onApply }: {
  qualifications?: TemplateQualifications;
  templates: ServicePlanTemplate[];
  draft: ServicePlanItem[];
  positions: ServicePosition[];
  onApply: (items: ServicePlanItem[], roster: ServicePosition[]) => void;
}) {
  const [id, setId] = useState("");
  const [undo, setUndo] = useState<{ plan: ServicePlanItem[]; roster: ServicePosition[]; next: ServicePlanItem[]; slots: ServicePosition[] }>();
  const options = templates.filter(template => template.active && template.items.some(item => !item.songRestricted));
  if (!draft.length || !options.length) return null;
  const source = options.find(template => template.id === id);
  const [heading, help, restore, added] = {
    en: ["Insert from template", "Includes notes and referenced roles. Event settings stay unchanged.", "Undo insertion", "Added volunteer slots"],
    de: ["Aus Vorlage einfügen", "Notizen und benötigte Dienste werden übernommen. Anlassdaten bleiben unverändert.", "Einfügen rückgängig machen", "Zusätzliche Dienste"],
    fr: ["Insérer depuis un modèle", "Inclut les notes et les rôles associés. Les paramètres restent inchangés.", "Annuler l’insertion", "Postes ajoutés"],
    it: ["Inserisci da modello", "Include note e ruoli associati. Le impostazioni restano invariate.", "Annulla inserimento", "Ruoli aggiunti"],
  }[getActiveLanguage()];
  return <details className="insert-template-items">
    <summary>{heading}</summary>
    <label>{translate("events.planTemplate")}<select value={source?.id ?? ""} onChange={e => setId(e.target.value)}>
      <option value="">{translate("events.chooseTemplate")}</option>
      {options.map(template => <option key={template.id} value={template.id}>{serviceTemplateLabel(template)}</option>)}
    </select></label>
    {source && <AgendaSelection key={source.id + ":" + source.revision} draft={draft}
      items={source.items.filter(item => !item.songRestricted).map(({ agendaItemId, sourceOffsetMinutes, responsibleContactIds, ...item }) => item)}
      template={{ source, positions, help, added, qualifications }} onCopy={(next, slots) => {
        if (!slots) return;
        setUndo({ plan: draft, roster: positions, next, slots });
        onApply(next, slots);
        setId("");
      }} />}
    {undo && undo.next === draft && undo.slots === positions &&
      <button type="button" className="button button-secondary" onClick={() => {
        onApply(undo.plan, undo.roster);
        setUndo(undefined);
      }}>{restore}</button>}
  </details>;
}

function slotAnchors(items: ServicePlanItem[]) {
  const anchors = new Map<number, number>();
  for (const { start, end, anchor } of liveSegments(items)) {
    for (let i = start; i < end; i++) if (isZeroDurationSong(items[i])) anchors.set(i, anchor);
  }
  return anchors;
}

// Track rows by their original indices. Reprises can have identical names and song IDs.
export function changedSongSlots(draft: ServicePlanItem[], items: ServicePlanItem[], omitted: Set<number>,
  merged: ServicePlanItem[], at: number) {
  const source = slotAnchors(items);
  const existing = slotAnchors(draft);
  const origin = draft.map((_, i) => ({ source: false, index: i }));
  origin.splice(at, 0, ...items.flatMap((_, index) => omitted.has(index) ? [] : [{ source: true, index }]));
  const changes: string[] = [];
  for (const [index, anchor] of slotAnchors(merged)) {
    if (merged[index].songRestricted) continue;
    const before = origin[index];
    const after = origin[anchor];
    const priorAnchor = (before.source ? source : existing).get(before.index);
    if (before.source === after.source && priorAnchor === after.index) continue;
    const name = merged[anchor].songRestricted ? "—" : merged[anchor].title;
    changes.push("#" + (index + 1) + " " + merged[index].title + " → #" + (anchor + 1) + " " + name);
  }
  return changes;
}

function AgendaSelection({ items: original, draft, onCopy, template, from, to }: {
  from?: AgendaClock; to?: AgendaClock;
  draft: ServicePlanItem[]; items: ServicePlanItem[];
  onCopy: (plan: ServicePlanItem[], slots?: ServicePosition[]) => void;
  template?: { qualifications: TemplateQualifications; source: ServicePlanTemplate; positions: ServicePosition[]; help: string; added: string };
}) {
  const [position, setPosition] = useState("end");
  const [adjust, setAdjust] = useState(false);
  const shift = shiftedAgendaTimes(original, from, to);
  const items = adjust && shift ? shift.shifted : original;
  const [shiftLabel, dayWarning] = {
    en: ["Shift fixed times to the new start", "These cues would fall on a different day. Deselect them or change the event times."],
    de: ["Feste Zeiten an den neuen Beginn anpassen", "Diese Punkte würden auf einen anderen Tag fallen. Abwählen oder die Anlasszeiten ändern."],
    fr: ["Décaler les horaires fixes selon le nouveau début", "Ces éléments changeraient de jour. Désélectionnez-les ou modifiez les horaires."],
    it: ["Sposta gli orari fissi al nuovo inizio", "Queste voci cambierebbero giorno. Deselezionale o modifica gli orari."],
  }[getActiveLanguage()];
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
  const wrongDay = adjust && shift ? [...shift.invalid].filter(index => !omitted.has(index)) : [];
  const selected = items.filter((_, index) => !omitted.has(index));
  const at = position === "end" ? draft.length : Number(position);
  const boundary = servicePlanBeforeCount(draft);
  const [firstCue, setFirstCue] = useState<number>();
  const indices = items.map((_, i) => i).filter(i => !omitted.has(i));
  const split = firstCue === undefined ? (at === 0 ? 0 : selected.length)
    : indices.filter(i => i < firstCue).length;
  const merged = insertAgendaItems(draft, selected, at, at === boundary ? split : undefined);
  const [firstLabel, allBefore, relativeHelp] = {
    en: ["First inserted item in the service", "All before the service", "Insertion uses relative timing and ignores fixed times."],
    de: ["Erster eingefügter Punkt im Gottesdienst", "Alle vor dem Gottesdienst", "Beim Einfügen gilt die relative Planung. Feste Uhrzeiten entfallen."],
    fr: ["Premier élément inséré dans le culte", "Tous avant le culte", "L’insertion utilise les horaires relatifs et ignore les heures fixes."],
    it: ["Prima voce inserita nel culto", "Tutte prima del culto", "L’inserimento usa tempi relativi e ignora gli orari fissi."]
  }[getActiveLanguage()];
  const [selectSection, clearSection, selectSlot, clearSlot, moved] = {
    en: ["Select section", "Clear section", "Select shared slot", "Clear shared slot", "Songs changing time slots"],
    de: ["Abschnitt auswählen", "Abschnitt abwählen", "Zeitblock auswählen", "Zeitblock abwählen", "Lieder mit geändertem Zeitblock"],
    fr: ["Sélectionner la section", "Désélectionner la section", "Sélectionner le créneau", "Désélectionner le créneau", "Chants qui changent de créneau"],
    it: ["Seleziona sezione", "Deseleziona sezione", "Seleziona blocco", "Deseleziona blocco", "Canti che cambiano blocco"],
  }[getActiveLanguage()];
  const changes = merged ? changedSongSlots(draft, items, omitted, merged, at) : [];
  const replacementChanges = template ? [] : changedSongSlots([], items, omitted, selected, 0);
  function timingWarning(lines: string[], action: string) {
    return lines.length > 0 && <div role="status">{action} · {moved}
      <ul>{lines.map(line => <li key={line} data-no-translate>{line}</li>)}</ul>
    </div>;
  }
  const groups = new Map(liveSegments(items).map(segment => [segment.anchor, segment]));
  function groupButton(start: number, end: number, section: boolean) {
    const indices = items.slice(start, end).flatMap((row, offset) => section || !row.isSectionHeading ? [start + offset] : []);
    if (indices.length < 2) return null;
    const include = indices.some(i => omitted.has(i));
    return <button type="button" className="button button-quiet" onClick={() => {
      const next = new Set(omitted);
      for (const i of indices) {
        if (include) next.delete(i);
        else next.add(i);
      }
      change(next);
    }}>{section ? (include ? selectSection : clearSection) : (include ? selectSlot : clearSlot)} ({indices.length})</button>;
  }
  function groupControl(index: number) {
    if (items[index].isSectionHeading) {
      const end = items.findIndex((row, i) => i > index && row.isSectionHeading);
      return groupButton(index, end < 0 ? items.length : end, true);
    }
    const segment = groups.get(index);
    return segment && groupButton(segment.start, segment.end, false);
  }
  const roles = new Set(selected.flatMap(effectiveServicePlanRoles).map(roleKey));
  const [keepRoster, setKeepRoster] = useState(false);
  const slots = template && (keepRoster ? template.positions : templateRoster(template.positions,
    template.source.positions.filter(slot => roles.has(roleKey(slot.name))), true));
  const roleReview = useTemplateRoleLinks(template ? selected : [], slots ?? []);
  const added = slots?.slice(template?.positions.length) ?? [];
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
          {item.startTime && " · " + (item.startTime !== original[index].startTime ? original[index].startTime + " → " : "") + item.startTime}
          {item.responsiblePositions?.length ? <span data-no-translate> · {item.responsiblePositions.join(", ")}</span> : null}
          {item.durationMinutes != null && " · " + item.durationMinutes + " min"}
          {item.arrangementUnavailable && " · " + unavailableArrangementLabels[getActiveLanguage()]}
        </label>
        {groupControl(index)}
      </li>)}</ol>
    </details>
    {shift && <label><input type="checkbox" checked={adjust} onChange={e => setAdjust(e.target.checked)} />
      {shiftLabel} · {from?.startTime} → {to?.startTime}</label>}
    {wrongDay.length > 0 && <p role="alert">{boundary !== null && translate("events.copyAgendaDraft") + " · "}{dayWarning} <span data-no-translate>{wrongDay.map(i => items[i].title).join(", ")}</span></p>}
    {template && roles.size > 0 && <label><input type="checkbox" className="template-existing-roster"
      checked={keepRoster} onChange={e => { setKeepRoster(e.currentTarget.checked); roleReview.resetLinks(); }} />
      {({ en: "Use existing positions only", de: "Nur bestehende Dienste verwenden",
        fr: "Utiliser uniquement les postes existants", it: "Usa solo gli incarichi esistenti" })[getActiveLanguage()]}
    </label>}
    {roleReview.controls}
    {(!template || !keepRoster) && <small>{template?.help ?? help}</small>}
    {template && added.length > 0 && <small>{template.added} ({added.length}) · {added.map(slot => templateSlotLabel(slot, template.qualifications)).join(", ")}</small>}
    {slots && slots.length > 40 && <small role="alert">{slots.length}/40</small>}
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
      {at === boundary && selected.length > 0 && <label>{firstLabel}
        <select value={indices[split] ?? items.length} onChange={e => setFirstCue(Number(e.target.value))}>
          {indices.map((i, order) => <option key={i} value={i} data-no-translate>{order + 1} · {items[i].title}</option>)}
          <option value={items.length}>{allBefore}</option>
        </select>
      </label>}
      <small>{boundary !== null && selected.some(item => item.startTime) ? relativeHelp : timingHelp}</small>
      {timingWarning(changes, insert)}
      {draft.length + selected.length > 100 && <small role="alert">{limit} ({draft.length + selected.length}/100)</small>}
      <button className="button button-secondary" type="button" disabled={!merged || roleReview.unresolved || (wrongDay.length > 0 && boundary === null) || Boolean(slots && slots.length > 40)}
        onClick={() => {
          const result = roleReview.mappedPlan
            ? insertAgendaItems(draft, roleReview.mappedPlan, at, at === boundary ? split : undefined)
            : merged;
          if (result) onCopy(result, slots);
        }}>{insert} ({selected.length})</button>
    </>}
    {timingWarning(replacementChanges, translate("events.copyAgendaDraft"))}
    {!template && <button className="button button-secondary" type="button" disabled={!selected.length || selected.length > 100 || wrongDay.length > 0} onClick={() => {
      onCopy(selected);
    }}>{translate("events.copyAgendaDraft")}</button>}
  </div>;
}
