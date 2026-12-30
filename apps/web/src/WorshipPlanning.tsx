import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Bookmark, Music2, Plus, Search, Trash2, X } from "lucide-react";
import { serviceCueLinkUrl, servicePlanLinkUrl } from "./service-plan-link";
import { songTimingWarnings } from "./live-run-sheet-schedule";
import { liveSegments, scheduleServicePlan, type Contact, type ServiceEvent, type ServicePlanItem, type ServicePlanTemplate, type WorshipSong, type WorshipSongArrangement } from "@smart-church/contracts";
import { ServicePlanResponsibilityEditor } from "./ServicePlanResponsibilityEditor";
import { WorshipProjectionFiles } from "./WorshipProjectionFiles";
import { defaultArrangementLabels, planArrangement, rehearsalLinks, unavailableArrangementLabels } from "./service-plan-song-details";
import { ArrangementRepair } from "./ArrangementRepair";
import { WorshipFiles } from "./WorshipFiles";
import { ServiceEventDefaultsFields } from "./ServiceEventDefaultsFields";
import { WorshipSongComments, type WorshipCommentAccess } from "./WorshipSongComments";
import { songCategoryPath, WorshipSongCategories, type SongCategories } from "./WorshipSongCategories";
import { songSourcePath, WorshipSongSources, type SongSources } from "./WorshipSongSources";
import { SongSelectLookup } from "./modules/churchtools-sync/SongSelectLookup";
import { ChurchToolsArrangementFiles } from "./modules/churchtools-sync/ChurchToolsArrangementFiles";
import { formatArrangementDuration, parseArrangementDuration, servicePlanArrangementPatch, servicePlanSongPatch, SongTimingReview, UseArrangementDuration } from "./WorshipArrangementDuration";
import { scopedTags, AppointmentTagFilter, EventCalendarFilter, eventMatchesAppointmentTags, eventMatchesCalendar, type EventCalendarIndex } from "./EventCalendarFilter";
import { StaffingRolePicker, type ServiceStaffingRole } from "./StaffingRoleCatalog";
import { servicePlanContactNames } from "./service-plan-responsibility-ui";
import { MissingRunSheetRoles } from "./MissingRunSheetRoles";
import { StaffingRoleSlotCounts, updateServicePlanRoleReference, updateStaffingSlotCount } from "./StaffingRoleSlotCounts";
import { QualificationLoadAlert, RoleQualificationPicker, useVolunteerQualifications } from "./VolunteerQualificationReview";
import { getActiveLanguage, translate } from "./i18n";
import { formatUserDate } from "./date-format";
import { csvCell } from "./service-exports";
import { songTemplateIndex, affectedSongTemplates, buildWorshipSongUsage, matchingArrangementUsage, songOccurrenceRows, songUsageRows, usageArrangementNames } from "./worship-song-usage";
import { activeDefaultArrangementId, availableSongArrangements, collectAgendaSongs, requiresPlannedArrangement, songFilterKey, songMatchesArrangementFilters, worshipArrangementSourceName } from "./worship-song-filters";
import { openServicePlanPrint } from "./service-plan-print";
import { useAgendaTemplateCalendars } from "./service-plan-template-metadata";
import { RunSheetRowActions, useRunSheetOrdering } from "./RunSheetRowActions";
import { sectionItemTotals, ServicePlanHeadingEditor } from "./ServicePlanHeadingEditor";
import { normalizeServicePlanTiming, ServicePlanTimingBoundary, withoutSourceOffsets } from "./ServicePlanTimingBoundary";
import type { DirectorySearchNavigation } from "./module-registry";
import { translateModuleMessage } from "./modules/translations";

type Tab = "songs" | "plans";
type ArrangementDraft = Omit<WorshipSongArrangement, "id" | "managedSource"> & { id?: string; durationText?: string; isDefault?: boolean; managedSourceId?: string | null };
type SongDraft = Omit<WorshipSong, "id" | "arrangements" | "categories" | "tags" | "defaultArrangementId" | "canEdit"> & { id?: string; categoriesText: string; tagsText: string; arrangements: ArrangementDraft[]; defaultArrangementChanged?: boolean;
  removedArrangements?: { index: number; item: ArrangementDraft }[];
};
type PlanDraft = Omit<ServicePlanTemplate, "id"> & { id?: string };


const SONGS_PER_PAGE = 30;

const emptySong = (): SongDraft => ({ title: "", authors: "", defaultKey: "", notes: "", categoriesText: "", tagsText: "", arrangements: [], active: true });
const splitSongLabels = (text: string) => text.split(",").map(label => label.trim()).filter(Boolean);
const labelKey = (label: string) => label.normalize("NFC").toLowerCase();
function songLabels(songs: WorshipSong[], field: "categories" | "tags") {
  const labels = new Map<string, string>();
  for (const song of songs) {
    for (const label of song[field] ?? []) {
      if (!labels.has(labelKey(label))) labels.set(labelKey(label), label);
    }
  }
  return [...labels].sort((left, right) => left[1].localeCompare(right[1]));
}

function undoArrangementRemoval(draft: SongDraft | null, choice: number) {
  const removed = draft?.removedArrangements?.[choice];
  if (!draft || !removed || draft.arrangements.length >= 40) return draft;
  const arrangements = [...draft.arrangements];
  let index = removed.index;
  // Replay subsequent removals to recover the original order even when undoing out of order.
  const removedArrangements = draft.removedArrangements?.flatMap((entry, step) => {
    if (step === choice) return [];
    if (step < choice) return [entry];
    if (entry.index < index) {
      index--;
      return [entry];
    }
    return [{ ...entry, index: entry.index + 1 }];
  });
  arrangements.splice(index, 0, removed.item);
  return { ...draft, arrangements, removedArrangements };
}

function ArrangementUndo({ draft, undo }: { draft: SongDraft; undo: (choice: number) => void }) {
  if (!draft.removedArrangements?.length) return null;
  const [label, limit] = {
    en: ["Undo removal", "Remove another arrangement first to stay within the limit of 40."],
    de: ["Entfernen rückgängig machen", "Zuerst ein anderes Arrangement entfernen. Maximal 40 sind möglich."],
    fr: ["Annuler le retrait", "Retirez d’abord un autre arrangement pour respecter la limite de 40."],
    it: ["Annulla rimozione", "Rimuovi prima un altro arrangiamento per rispettare il limite di 40."],
  }[getActiveLanguage()];
  return <div className="arrangement-undo">
    {draft.removedArrangements.map(({ item }, choice) => <button key={choice} type="button" className="button button-secondary"
      onClick={() => undo(choice)} disabled={draft.arrangements.length >= 40}>
      {label} · <span data-no-translate>{[item.name || "#" + (choice + 1), item.key].filter(Boolean).join(" · ")}</span>
    </button>)}
    {draft.arrangements.length >= 40 && <small>{limit}</small>}
  </div>;
}

function ArchivedArrangements({ song, draft, restore }: {
  song?: WorshipSong; draft: SongDraft; restore: (item: WorshipSongArrangement) => void;
}) {
  if (!song?.active || song.canEdit === false) return null;
  const archived = song.arrangements.filter(item => !item.active &&
    !draft.arrangements.some(current => current.id === item.id) &&
    !draft.removedArrangements?.some(entry => entry.item.id === item.id));
  if (!archived.length) return null;
  const [title, action, limit] = {
    en: ["Archived arrangements", "Restore to draft", "Remove an arrangement first. The limit is 40."],
    de: ["Archivierte Arrangements", "Im Entwurf wiederherstellen", "Zuerst ein Arrangement entfernen. Maximal 40 sind möglich."],
    fr: ["Arrangements archivés", "Restaurer dans le brouillon", "Retirez un arrangement. La limite est de 40."],
    it: ["Arrangiamenti archiviati", "Ripristina nella bozza", "Rimuovi un arrangiamento. Il limite è 40."],
  }[getActiveLanguage()];
  return <details className="archived-arrangements">
    <summary>{title} · {archived.length}</summary>
    {draft.arrangements.length >= 40 && <p>{limit}</p>}
    <ul>{archived.map(item => <li key={item.id}>
      <button type="button" className="button button-secondary" disabled={draft.arrangements.length >= 40}
        onClick={() => restore(item)}>{action} · <span data-no-translate>{[item.name, item.key, item.bpm && item.bpm + " BPM",
          item.timeSignature, item.managedSource?.name || item.source].filter(Boolean).join(" · ")}</span></button>
    </li>)}</ul>
  </details>;
}

function arrangementFields(item: ArrangementDraft | undefined, song: Pick<WorshipSong, "defaultKey" | "bpm" | "timeSignature">) {
  if (!item) return ["", song.defaultKey?.trim(), song.bpm && song.bpm + " BPM", song.timeSignature?.trim(), ""];
  const bpm = item.bpm ?? song.bpm;
  const seconds = item.durationText === undefined ? item.durationSeconds : parseArrangementDuration(item.durationText);
  return [item.name.trim(), item.key?.trim() || song.defaultKey?.trim(), bpm && bpm + " BPM", item.timeSignature?.trim() || song.timeSignature?.trim(),
    formatArrangementDuration(seconds === undefined ? item.durationSeconds : seconds)];
}

function arrangementSummary(...args: Parameters<typeof arrangementFields>) {
  return arrangementFields(...args).filter(Boolean).join(" · ") || "—";
}

export function ArrangementImpact({ song, draft, events, today, plans, catalog = [], departmentId }: {
  departmentId?: string;
  catalog?: readonly WorshipSong[];
  plans: readonly ServicePlanTemplate[];
  song?: WorshipSong; draft: SongDraft; events?: readonly ServiceEvent[]; today: string;
}) {
  const before = song?.arrangements.find(item => item.active && item.id === song.defaultArrangementId);
  const after = draft.arrangements.find(item => item.isDefault) ?? draft.arrangements[0];
  const defaultAffected = Boolean(song && (before?.id !== after?.id || (after && !after.id) ||
    JSON.stringify(arrangementFields(before, song)) !== JSON.stringify(arrangementFields(after, draft))));
  const removed = song?.arrangements.filter(item => item.active && !draft.arrangements.some(candidate => candidate.id === item.id)) ?? [];
  const restored = song?.arrangements.filter(item => !item.active && draft.arrangements.some(candidate => candidate.id === item.id)) ?? [];
  const edits = new Map<string, ArrangementDraft>();
  const edited = song?.arrangements.filter(item => {
    const next = draft.arrangements.find(candidate => candidate.id === item.id);
    if (!item.active || !next || JSON.stringify(arrangementFields(item, song)) === JSON.stringify(arrangementFields(next, draft))) return false;
    edits.set(item.id, next);
    return true;
  }) ?? [];
  const affected = [...removed, ...restored, ...edited];
  const active = defaultAffected || affected.length > 0;
  const usage = useMemo(() => {
    if (!active || !events || !song) return [];
    const implicit = new Set(events.filter(event => event.timePlan?.some(item =>
      item.songId === song.id && item.arrangementId == null && !item.arrangementUnavailable &&
      !item.songRestricted && !item.isSectionHeading)).map(event => event.id));
    return (buildWorshipSongUsage(events, today, null, true).get(song.id) ?? []).map(event => ({
      event, usesDefault: implicit.has(event.id),
    }));
  }, [active, events, today, song]);
  if (!song || !active) return null;
  const [heading, unavailable, removedLabel, defaultLabel] = {
    en: ["Upcoming services affected", "Schedule unavailable", "Removed arrangement", "Default arrangement"],
    de: ["Betroffene kommende Gottesdienste", "Dienstplan nicht verfügbar", "Entferntes Arrangement", "Standardarrangement"],
    fr: ["Prochains cultes concernés", "Planning indisponible", "Arrangement supprimé", "Arrangement par défaut"],
    it: ["Prossimi culti interessati", "Programma non disponibile", "Arrangiamento rimosso", "Arrangiamento predefinito"],
  }[getActiveLanguage()];
  const restoredLabel = { en: "Restored arrangement", de: "Wiederhergestelltes Arrangement",
    fr: "Arrangement restauré", it: "Arrangiamento ripristinato" }[getActiveLanguage()];
  const editedLabel = { en: "Edited arrangement", de: "Bearbeitetes Arrangement",
    fr: "Arrangement modifié", it: "Arrangiamento modificato" }[getActiveLanguage()];
  const changeLabel = (id: string) => edits.has(id) ? editedLabel : restored.some(item => item.id === id) ? restoredLabel : removedLabel;
  const inheritedLabel = !before && !after ? {
    en: "Song defaults", de: "Song-Standardwerte", fr: "Valeurs du chant", it: "Valori del brano"
  }[getActiveLanguage()] : defaultLabel;
  const label = (item?: WorshipSongArrangement) => {
    const next = item && edits.get(item.id);
    return arrangementSummary(item, song) + (next ? " → " + arrangementSummary(next, draft) : "");
  };
  const templates = affectedSongTemplates(plans, song.id, defaultAffected, new Set(affected.map(item => item.id)));
  const templateLabel = {
    en: "Affected service templates", de: "Betroffene Ablaufvorlagen",
    fr: "Modèles de culte concernés", it: "Modelli di culto interessati",
  }[getActiveLanguage()];
  const byId = new Map(catalog.map(entry => [entry.id, entry]));
  const schedules = new Map(events?.map(entry => [entry.id, entry.timePlan ?? []]));
  const excessLabel = { en: "Over scheduled time by at least", de: "Zeitüberschreitung mindestens",
    fr: "Dépassement minimal", it: "Sforamento minimo" }[getActiveLanguage()];
  const [openPlan, openCue] = {
    en: ["Open saved run sheet in a new tab", "Open saved cue in a new tab"],
    de: ["Gespeicherten Ablauf in neuem Tab öffnen", "Gespeicherten Ablaufpunkt in neuem Tab öffnen"],
    fr: ["Ouvrir le déroulé enregistré dans un nouvel onglet", "Ouvrir l’élément enregistré dans un nouvel onglet"],
    it: ["Apri la scaletta salvata in una nuova scheda", "Apri la voce salvata in una nuova scheda"]
  }[getActiveLanguage()];
  const templatePlans = new Map(plans.map(plan => [plan.id, plan.items]));
  const minimum = { en: "Minimum slot", de: "Mindestdauer", fr: "Durée minimale", it: "Durata minima" }[getActiveLanguage()];
  const impacts = usage.flatMap(({ event, usesDefault }) => {
    const implicit = defaultAffected && usesDefault;
    const impacted = affected.filter(item => event.arrangements.includes(item.id));
    if (!implicit && !impacted.length) return [];
    const plan = schedules.get(event.id) ?? [];
    const cues = event.cues.filter(cue => {
      const item = plan[cue.index];
      return item && !item.arrangementUnavailable && (item.arrangementId
        ? impacted.some(version => version.id === item.arrangementId) : implicit);
    });
    const eventUrl = departmentId && servicePlanLinkUrl(window.location.href, departmentId, event.id);
    const cueIds = new Map<string, number>();
    for (const { agendaItemId: id } of plan) {
      if (id) cueIds.set(id, (cueIds.get(id) ?? 0) + 1);
    }
    const linkedCues = cues.map(cue => {
      const id = plan[cue.index].agendaItemId;
      const href = id && departmentId && cueIds.get(id) === 1
        ? serviceCueLinkUrl(window.location.href, departmentId, event.id, id) : null;
      return { ...cue, href };
    });
    return [{ event, eventUrl, cues: linkedCues, plan }];
  });
  const timingPreview = (plan: ServicePlanItem[], indexes: number[]) => {
    const touched = new Set<number>();
    const selected = new Set(indexes);
    const seconds = new Map<number, number>();
    for (const { start, end, anchor } of liveSegments(plan)) {
      if (plan[anchor].songRestricted) continue;
      for (let i = start; i < end; i++) {
        if (selected.has(i)) {
          touched.add(anchor);
          break;
        }
      }
    }
    if (!touched.size) return null;
    plan.forEach((item, index) => {
      if (!item.songId || item.songRestricted || item.arrangementUnavailable || item.isSectionHeading) return;
      const arrangement: ArrangementDraft | undefined = item.songId === song.id
        ? item.arrangementId ? draft.arrangements.find(version => version.id === item.arrangementId) : after
        : planArrangement(byId.get(item.songId), item.arrangementId);
      const duration = arrangement?.durationText == null ? arrangement?.durationSeconds : parseArrangementDuration(arrangement.durationText);
      if (duration) seconds.set(index, duration);
    });
    return songTimingWarnings(plan, seconds).filter(row => touched.has(row.anchor)).map(row =>
      <p key={row.anchor}>#{row.anchor + 1} · {excessLabel} {formatArrangementDuration(row.excess)} · {minimum} {row.minutesNeeded} min</p>);
  };
  return <aside className="arrangement-impact directory-card">
    <strong>{heading} · {events ? impacts.length : unavailable}</strong>
    {defaultAffected && <p>{inheritedLabel} · <span data-no-translate>{arrangementSummary(before, song)} → {arrangementSummary(after, draft)}</span></p>}
    <ul>{impacts.map(({ event, eventUrl, cues, plan }) => <li key={event.id}>
      {formatUserDate(event.eventDate)} {event.startTime} · <span data-no-translate>{event.title}</span>
      {eventUrl && <> · <a href={eventUrl} target="_blank" rel="noopener noreferrer">{openPlan}</a></>}
      <ul>{cues.map(cue => <li key={cue.index}>
        <span data-no-translate>#{cue.index + 1} · {cue.title}</span> · {cue.arrangementId
          ? <>{changeLabel(cue.arrangementId)} · <span data-no-translate>{label(affected.find(item => item.id === cue.arrangementId))}</span></>
          : inheritedLabel}
        {cue.href && <> · <a href={cue.href} target="_blank" rel="noopener noreferrer">{openCue}</a></>}
      </li>)}</ul>
      {timingPreview(plan, cues.map(cue => cue.index))}
    </li>)}</ul>
    {templates.length > 0 && <details open>
      <summary>{templateLabel} · {templates.length}</summary>
      {templates.map(template => <div key={template.id}>
        <strong data-no-translate>{template.name}</strong>
        <ul>{template.items.map(item => <li key={item.number}>
          <span data-no-translate>#{item.number} · {item.title}</span> · {item.arrangementId
            ? <>{changeLabel(item.arrangementId)} · <span data-no-translate>{label(affected.find(candidate => candidate.id === item.arrangementId))}</span></>
            : inheritedLabel}
        </li>)}</ul>
        {timingPreview(templatePlans.get(template.id) ?? [], template.items.map(item => item.number - 1))}
      </div>)}
    </details>}
  </aside>;
}

function editSongDraft(song: WorshipSong): SongDraft {
  const { categories, tags, defaultArrangementId, canEdit: _canEdit, ...rest } = song;
  return { ...rest, categoriesText: (categories ?? []).join(", "), tagsText: (tags ?? []).join(", "),
    arrangements: song.arrangements.filter(arrangement => arrangement.active)
      .map(({ managedSource, ...arrangement }) => ({ ...arrangement, managedSourceId: managedSource?.id,
        isDefault: arrangement.id === defaultArrangementId || undefined })) };
}

function KeepCueMinutes({ item, checked, setChecked, arrangement }: { arrangement?: boolean;
  item: ServicePlanItem; checked: boolean; setChecked: (value: boolean) => void;
}) {
  if (!item.durationMinutes) return null;
  const label = { en: "Keep scheduled minutes", de: "Geplante Minuten beibehalten",
    fr: "Conserver la durée prévue", it: "Mantieni la durata prevista" }[getActiveLanguage()];
  return <label className="event-registration-toggle"><input type="checkbox" checked={checked}
    onChange={event => setChecked(event.currentTarget.checked)} />{label} ({item.durationMinutes} min) · {translate(arrangement ? "events.arrangement" : "events.chooseSong")}</label>;
}

export function PlanSongPicker({ item, songs, id, onChoose }: {
  item: ServicePlanItem; songs: readonly WorshipSong[]; id?: string; onChoose: (song?: WorshipSong, arrangementId?: string, keepMinutes?: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [keepMinutes, setKeepMinutes] = useState(false);
  const [search, missing, restricted] = {
    en: ["Find song", "Song unavailable", "Restricted song"],
    de: ["Lied suchen", "Lied nicht verfügbar", "Geschütztes Lied"],
    fr: ["Chercher un chant", "Chant indisponible", "Chant protégé"],
    it: ["Cerca canto", "Canto non disponibile", "Canto riservato"],
  }[getActiveLanguage()];
  const label = translate("events.chooseSong");
  if (item.songRestricted) return <select id={id} aria-label={label} disabled><option>{restricted}</option></select>;
  const current = item.songId && songs.find(song => song.id === item.songId);
  const describe = (song: WorshipSong, version = planArrangement(song)) => [song.title, song.authors, song.ccliNumber && "CCLI #" + song.ccliNumber,
    arrangementMetadata(song, version, true)].filter(Boolean).join(" · ");
  const terms = songFilterKey(query).split(/\s+/).filter(Boolean);
  const pinned = current && (item.arrangementUnavailable || (item.arrangementId && item.arrangementId !== current.defaultArrangementId));
  const selected = pinned ? JSON.stringify([item.songId, item.arrangementUnavailable ? null : item.arrangementId]) : item.songId ?? "";
  const linked = current && !item.arrangementUnavailable && planArrangement(current, item.arrangementId);
  const alternates = new Map<string, { song: WorshipSong; version: WorshipSongArrangement; description: string }>();
  const matches = songs.filter(song => {
    if (!song.active) return false;
    if (!terms.length) return true;
    for (const version of song.arrangements) {
      if (!version.active || version.id === song.defaultArrangementId) continue;
      const description = describe(song, version);
      const normalized = songFilterKey(description);
      if (terms.every(term => normalized.includes(term))) {
        alternates.set(JSON.stringify([song.id, version.id]), { song, version, description });
      }
    }
    const text = songFilterKey(describe(song));
    return terms.every(term => text.includes(term));
  });
  return <div className="template-arrangement">
    <label>{label}
      <select id={id} aria-label={label} value={selected} onChange={event => {
        const value = event.currentTarget.value;
        const alternate = alternates.get(value);
        const choice = alternate?.song ?? matches.find(song => song.id === value);
        if (value && !choice) return;
        setQuery("");
        onChoose(choice, alternate?.version.id, Boolean(item.durationMinutes && keepMinutes));
        setKeepMinutes(false);
      }}>
        <option value="">{translate("events.noSong")}</option>
        {pinned && current && !alternates.has(selected) && <option disabled value={selected} data-no-translate>
          {linked ? describe(current, linked) : current.title + " · " + unavailableArrangementLabels[getActiveLanguage()]}
        </option>}
        {!pinned && item.songId && (!current || !matches.includes(current)) && <option disabled value={item.songId}>
          {current ? describe(current) + (current.active ? "" : " · " + translate("events.songArchivedStatus")) : missing}
        </option>}
        {matches.map(song => <option key={song.id} data-no-translate value={song.id}>{describe(song)}</option>)}
        {alternates.size > 0 && <optgroup label={translate("events.arrangement")}>
          {[...alternates].map(([value, { description }]) =>
            <option key={value} data-no-translate value={value}>{description}</option>)}
        </optgroup>}
      </select>
    </label>
    <KeepCueMinutes item={item} checked={keepMinutes} setChecked={setKeepMinutes} />
    <details><summary>{search}{terms.length > 0 && " (" + (matches.length + alternates.size) + ")"}</summary>
      <input type="search" aria-label={search} placeholder={search} value={query}
        onChange={event => setQuery(event.currentTarget.value)} onKeyDown={event => {
          if (event.key === "Enter") event.preventDefault();
        }} />
    </details>
  </div>;
}

export function PlanArrangementPicker({ item, song, onChange }: {
  item: ServicePlanItem; song?: WorshipSong; onChange: (patch: Partial<ServicePlanItem>) => void;
}) {
  const [keepMinutes, setKeepMinutes] = useState(false);
  if (item.songRestricted) return null;
  const language = getActiveLanguage();
  if (!song) return <select disabled aria-label={translate("events.arrangement")}>
    <option>{unavailableArrangementLabels[language]}</option>
  </select>;
  const arrangement = planArrangement(song, item.arrangementUnavailable ? null : item.arrangementId);
  const unavailable = item.arrangementUnavailable || Boolean(item.arrangementId && !arrangement);
  const archived = arrangement && !arrangement.active;
  const links = rehearsalLinks(song, arrangement);
  const metadata = unavailable ? unavailableArrangementLabels[language] : arrangementMetadata(song, arrangement, true);
  function optionLabel(source: WorshipSong, candidate?: WorshipSongArrangement) {
    const id = candidate?.id;
    const resolved = candidate ?? planArrangement(source);
    const next = unavailable || item.arrangementId !== id
      ? servicePlanArrangementPatch(item, source, id, Boolean(item.durationMinutes && keepMinutes)).durationMinutes : undefined;
    const timing = next === undefined ? "" : item.durationMinutes == null
      ? next + " min" : item.durationMinutes + " → " + next + " min";
    return [!candidate && defaultArrangementLabels[language], arrangementMetadata(source, resolved, true), timing]
      .filter(Boolean).join(" · ");
  }
  return <div className="template-arrangement">
    <label>{translate("events.arrangement")}
      <select aria-label={translate("events.arrangement")} value={unavailable ? "unavailable" : item.arrangementId ?? ""}
        onChange={event => {
          onChange(servicePlanArrangementPatch(item, song, event.currentTarget.value || undefined, Boolean(item.durationMinutes && keepMinutes)));
          setKeepMinutes(false);
        }}>
        {unavailable && <option disabled value="unavailable">{unavailableArrangementLabels[language]}</option>}
        {archived && <option disabled value={arrangement.id}>{arrangement.name} · {translate("events.songArchivedStatus")}</option>}
        <option value="" data-no-translate>{optionLabel(song)}</option>
        {song.arrangements.filter(candidate => candidate.active).map(candidate => <option key={candidate.id} value={candidate.id} data-no-translate>
          {optionLabel(song, candidate)}
        </option>)}
      </select>
    </label>
    <KeepCueMinutes arrangement item={item} checked={keepMinutes} setChecked={setKeepMinutes} />
    <small aria-live="polite">
      <span data-no-translate>{metadata}</span>
      {links.chart && <> · <a href={links.chart} target="_blank" rel="noreferrer">{translate("events.chartLink")}</a></>}
      {links.audio && <> · <a href={links.audio} target="_blank" rel="noreferrer">{translate("events.audioLink")}</a></>}
    </small>
  </div>;
}

function arrangementMetadata(song: WorshipSong, arrangement?: WorshipSongArrangement, includeName = false) {
  const bpm = arrangement?.bpm ?? song.bpm;
  return [
    includeName ? arrangement?.name : undefined,
    arrangement?.key || song.defaultKey,
    bpm ? `${bpm} BPM` : undefined,
    arrangement?.timeSignature || song.timeSignature,
    arrangement?.durationSeconds != null ? translate("events.arrangementDurationValue").replace("{duration}", formatArrangementDuration(arrangement.durationSeconds)) : undefined,
    arrangement && worshipArrangementSourceName(arrangement),
  ].filter(Boolean).join(" · ");
}

const upcomingLabels = {
  en: ["Today and later", "Next 30 days", "Next 90 days", "Upcoming date range", "Scheduled", "Not scheduled in this period", "Next scheduled", "Upcoming plans ({count})", "Export song schedule"],
  de: ["Ab heute", "Nächste 30 Tage", "Nächste 90 Tage", "Zukünftiger Zeitraum", "Eingeplant", "In diesem Zeitraum nicht eingeplant", "Als Nächstes geplant", "Geplante Einsätze ({count})", "Liedplanung exportieren"],
  fr: ["À partir d’aujourd’hui", "30 prochains jours", "90 prochains jours", "Période à venir", "Planifié", "Non planifié sur cette période", "Prochaine utilisation", "À venir ({count})", "Exporter les chants prévus"],
  it: ["Da oggi", "Prossimi 30 giorni", "Prossimi 90 giorni", "Periodo futuro", "In programma", "Non in programma nel periodo", "Prossimo utilizzo", "In programma ({count})", "Esporta brani in programma"],
};

const archivedUsageLabels = { en: "Uses an archived arrangement", de: "Verwendet ein archiviertes Arrangement",
  fr: "Utilise un arrangement archivé", it: "Usa un arrangiamento archiviato" };
const selectionLabels = {
  en: ["Uses the current default", "Unavailable arrangement"],
  de: ["Verwendet das aktuelle Standardarrangement", "Arrangement nicht verfügbar"],
  fr: ["Utilise l’arrangement par défaut actuel", "Arrangement indisponible"],
  it: ["Usa l’arrangiamento predefinito attuale", "Arrangiamento non disponibile"],
};
const exactUsageLabels = {
  en: "Count only scheduled arrangements matching the arrangement filters",
  de: "Nur eingeplante Arrangements zählen, die den Arrangementfiltern entsprechen",
  fr: "Compter uniquement les arrangements programmés correspondant aux filtres d’arrangement",
  it: "Conta solo gli arrangiamenti programmati che corrispondono ai filtri degli arrangiamenti",
};

const outsidePeriodLabels = {
  en: "These dates fall outside the selected period. Include past and upcoming services to keep both dates.",
  de: "Die Daten liegen außerhalb des gewählten Zeitraums. Vergangene und kommende Gottesdienste einschließen, um beide Daten zu behalten.",
  fr: "Ces dates dépassent la période choisie. Incluez les cultes passés et à venir pour conserver les deux dates.",
  it: "Le date non rientrano nel periodo scelto. Includi i culti passati e futuri per mantenere entrambe le date.",
};

const combinedUsageLabels = {
  en: ["Date range including past and upcoming services", "Services ({count})", "Latest service"],
  de: ["Zeitraum mit vergangenen und kommenden Gottesdiensten", "Gottesdienste ({count})", "Letzter Termin"],
  fr: ["Période incluant les cultes passés et à venir", "Cultes ({count})", "Date la plus récente"],
  it: ["Intervallo con culti passati e futuri", "Culti ({count})", "Data più recente"],
};

const usageExport = {
  en: ["Export song usage", "Song", "Authors", "CCLI", "Total services", "Date", "Time", "Event", "Arrangements"],
  de: ["Liedverwendung exportieren", "Lied", "Autoren", "CCLI", "Veranstaltungen insgesamt", "Datum", "Uhrzeit", "Veranstaltung", "Arrangements"],
  fr: ["Exporter les utilisations", "Chant", "Auteurs", "CCLI", "Total des événements", "Date", "Heure", "Événement", "Arrangements"],
  it: ["Esporta utilizzo brani", "Brano", "Autori", "CCLI", "Totale eventi", "Data", "Ora", "Evento", "Arrangiamenti"],
};

export function SongArrangementDetails({ song, initialArrangementId, planned, arrangements, files, churchToolsFiles, comments, showAll }: {
  initialArrangementId?: string | null;
  planned?: ReadonlySet<string | undefined>;
  song: WorshipSong; arrangements: readonly WorshipSongArrangement[];
  showAll: boolean;
  comments?: WorshipCommentAccess;
  churchToolsFiles?: { departmentId: string; csrfToken: string };
  files?: { departmentId: string; csrfToken: string; canManage: boolean; canUpload: boolean };
}) {
  const [selectedId, setSelectedId] = useState(initialArrangementId);
  const defaultId = activeDefaultArrangementId(song);
  // A missing cue must not silently inherit the version used by another cue of the same song.
  const missingLink = initialArrangementId === null || Boolean(initialArrangementId && !arrangements.some(option => option.id === initialArrangementId));
  const selected = arrangements.find(arrangement => arrangement.id === selectedId)
    ?? (missingLink ? undefined : arrangements.find(arrangement => arrangement.id === defaultId) ?? arrangements[0]);
  const unavailablePlan = !arrangements.length && requiresPlannedArrangement(planned);
  const needsChoice = unavailablePlan || (missingLink && !selected);
  const previewLabel = {
    en: "Choose an arrangement to preview", de: "Arrangement für die Vorschau wählen",
    fr: "Choisir un arrangement à prévisualiser", it: "Scegli un arrangiamento da visualizzare",
  }[getActiveLanguage()];
  const listArrangements = showAll && arrangements.length > 1;
  const showSingleName = arrangements.length === 1 && (showAll || Boolean(planned || initialArrangementId));
  const metadata = needsChoice || listArrangements ? "" : arrangementMetadata(song, selected, showSingleName);
  const arrangementLabel = `${translate("events.arrangement")} · ${song.title}`;

  return <>
    {(missingLink || unavailablePlan) && <small role="status">{translate("events.agendaSongUnavailable")}</small>}
    {listArrangements ? <ul className="worship-arrangements-list" aria-label={arrangementLabel}>
      {arrangements.map(arrangement => <li key={arrangement.id}>
        <button className="button button-quiet" type="button" aria-pressed={arrangement.id === selected?.id}
          onClick={() => setSelectedId(arrangement.id)}>{arrangementMetadata(song, arrangement, true)}
          {arrangement.id === defaultId ? " · " + translate("events.worshipDefaultArrangement") : ""}</button>
      </li>)}
    </ul> : (arrangements.length > 1 || (missingLink && arrangements.length > 0)) && <details open={missingLink || undefined}>
      <summary>{missingLink ? previewLabel : translate("events.arrangement")}</summary>
      <select aria-label={arrangementLabel} value={selected?.id ?? ""}
        onChange={event => setSelectedId(event.currentTarget.value)}>
        {needsChoice && <option value="" disabled>{previewLabel}</option>}
        {arrangements.map(arrangement => <option key={arrangement.id} value={arrangement.id}>{arrangement.name}
          {arrangement.id === defaultId ? " · " + translate("events.worshipDefaultArrangement") : ""}</option>)}
      </select>
    </details>}
    {(metadata || selected?.chartUrl || selected?.audioUrl) && <small aria-live="polite">
      {metadata}
      {selected?.chartUrl && <>{metadata && " · "}<a href={selected.chartUrl} target="_blank" rel="noreferrer">{translate("events.chartLink")}</a></>}
      {selected?.audioUrl && <>{(metadata || selected.chartUrl) && " · "}<a href={selected.audioUrl} target="_blank" rel="noreferrer">{translate("events.audioLink")}</a></>}
    </small>}
    {files && selected?.active && <WorshipFiles key={selected.id} id={selected.id} target="arrangements" {...files} />}
    {churchToolsFiles && selected?.active && <ChurchToolsArrangementFiles key={"churchtools:" + selected.id}
      arrangementId={selected.id} {...churchToolsFiles} />}
    {comments && selected?.active && <WorshipSongComments key={`${comments.departmentId}:${selected.id}`}
      songId={song.id} arrangementId={selected.id} {...comments} />}
  </>;
}

const emptyPlan = (): PlanDraft => ({ name: "", description: "", positions: [], items: [], active: true });
const localizedError = (message: string) => translateModuleMessage("core-events", getActiveLanguage(), message);

export function WorshipPlanning({ departmentId, csrfToken, canManage, onOpenCcliReport, canLookupSongSelect, canViewChurchToolsArrangementFiles, onClose, onChanged, onNotice, selectedSongId, selectedArrangementId, directorySearch, selectedSongRequestId, onSelectedSongHandled, initialTemplate, contacts, staffingRoleCatalog, usageEvents, calendarIndex, today, onOpenUsageEvent, agenda, initialAgendaSong, worshipFileAccess }: { departmentId: string; csrfToken: string; canManage: boolean; onOpenCcliReport?: () => void; canLookupSongSelect?: boolean; canViewChurchToolsArrangementFiles?: boolean; contacts: Contact[]; staffingRoleCatalog: Parameters<typeof MissingRunSheetRoles>[0]["catalog"]; usageEvents?: readonly ServiceEvent[]; calendarIndex?: EventCalendarIndex; today: string; worshipFileAccess?: { canUpload: boolean }; agenda?: Pick<ServiceEvent, "title" | "timePlan">; initialAgendaSong?: { id: string; arrangementId?: string | null }; onOpenUsageEvent: (eventId: string, cue?: { index: number; songId: string }) => void; onClose: () => void; onChanged: () => void; onNotice: (message: string) => void; selectedSongId?: string; selectedArrangementId?: string | null; directorySearch?: DirectorySearchNavigation; selectedSongRequestId?: number; onSelectedSongHandled?: (requestId: number) => void; initialTemplate?: Omit<ServicePlanTemplate, "id"> }) {
  const staffingRoles = staffingRoleCatalog.roles;
  const filePermissions = worshipFileAccess ? {
    departmentId, csrfToken, canManage, canUpload: canManage && worshipFileAccess.canUpload,
  } : undefined;
  const [tab, setTab] = useState<Tab>(canManage && initialTemplate ? "plans" : "songs");
  const planCalendars = useAgendaTemplateCalendars(departmentId, tab === "plans");
  const [songs, setSongs] = useState<WorshipSong[]>([]);
  const [plans, setPlans] = useState<ServicePlanTemplate[]>([]);
  const { items: qualifications, failed: qualificationFailure, reload: reloadQualifications } = useVolunteerQualifications(departmentId, undefined, canManage, 0);
  const [songDraft, setSongDraft] = useState<SongDraft | null>(null);
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(canManage ? initialTemplate ?? null : null);
  const templateIndex = useMemo(() => songTemplateIndex(canManage ? plans : []), [canManage, plans]);
  const targetPlanItem = useRef<number | null>(null);
  function editPlan(plan: ServicePlanTemplate, index?: number) {
    if (!canManage) return;
    targetPlanItem.current = index ?? null;
    setTab("plans");
    setPlanDraft({ ...plan, positions: plan.positions.map(position => ({ ...position,
      qualificationIds: position.qualificationIds ? [...position.qualificationIds] : undefined })),
      items: plan.items.map(item => ({ ...item })) });
  }
  useEffect(() => {
    if (tab !== "plans" || !planDraft || targetPlanItem.current === null) return;
    const target = document.getElementById("template-song-" + targetPlanItem.current);
    targetPlanItem.current = null;
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  }, [tab, planDraft]);
  const planHeadingDurations = sectionItemTotals(planDraft?.items ?? []);
  const runSheetOrdering = useRunSheetOrdering(planDraft?.items ?? [], (items) => setPlanDraft((current) => current ? { ...current, items: normalizeServicePlanTiming(current.items, items) } : current));
  const [search, setSearch] = useState("");
  const [songPagination, setSongPagination] = useState({ scope: "", index: 0 });
  const [categoryFilter, setCategoryFilter] = useState("");
  const [songCategoryFilter, setSongCategoryFilter] = useState("");
  const [songCategoryAccess, setSongCategoryAccess] = useState<SongCategories>();
  const [songCategoryEditorOpen, setSongCategoryEditorOpen] = useState(false);
  const [songCategoryRevision, setSongCategoryRevision] = useState(0);
  const [songSources, setSongSources] = useState<SongSources>();
  const [songSourceEditorOpen, setSongSourceEditorOpen] = useState(false);
  const [songSourceRevision, setSongSourceRevision] = useState(0);
  const [tagFilter, setTagFilter] = useState("");
  const [agendaOnly, setAgendaOnly] = useState(Boolean(agenda));
  const [songStatus, setSongStatus] = useState<"active" | "archived" | "all">("active");
  const [practiceOnly, setPracticeOnly] = useState(false);
  const [showAllArrangements, setShowAllArrangements] = useState(false);
  const [markedOnly, setMarkedOnly] = useState(false);
  const [markedSongs, setMarkedSongs] = useState<Set<string>>();
  const [marksRevision, setMarksRevision] = useState(0);
  const [marksFailed, setMarksFailed] = useState(false);
  const [markSaving, setMarkSaving] = useState(false);
  const [bpmFilter, setBpmFilter] = useState("");
  const [meterFilter, setMeterFilter] = useState("");
  const [keyFilter, setKeyFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [usagePeriod, setUsagePeriod] = useState("all");
  const [usageFrom, setUsageFrom] = useState("");
  const [usageTo, setUsageTo] = useState("");
  const [usageCalendar, setUsageCalendar] = useState("");
  const [usageAppointmentTags, setUsageAppointmentTags] = useState(() => new Set<string>());
  const [requireAllTags, setRequireAllTags] = useState(false);
  const [usageFilter, setUsageFilter] = useState("all");
  const [usageOrder, setUsageOrder] = useState("name");
  const [expandedUsage, setExpandedUsage] = useState<string>();
  const future = upcomingLabels[getActiveLanguage()];
  const upcoming = usagePeriod.startsWith("next-");
  const periodValue = usagePeriod.replace(/^next-/, "");
  const combined = usagePeriod === "combined";
  const rangeLabels = combinedUsageLabels[getActiveLanguage()];
  const customUsage = combined || periodValue === "custom";
  const reversed = usageFrom !== "" && usageTo !== "" && usageFrom > usageTo;
  const outsidePeriod = customUsage && !combined && !reversed && [usageFrom, usageTo].some(date =>
    date !== "" && (upcoming ? date < today : date >= today));
  const usageRangeInvalid = customUsage && (reversed || outsidePeriod);
  const [exactUsage, setExactUsage] = useState(false);
  const archivedUsage = canManage && usageFilter === "archived";
  const selection = usageFilter === "default" || usageFilter === "unavailable" ? usageFilter : "all";
  const songUsage = useMemo(() => {
    if (!usageEvents || usageRangeInvalid) return undefined;
    const period = customUsage ? { from: usageFrom, to: usageTo, includeUpcoming: combined } : periodValue === "all" ? null : Number(periodValue);
    const events = usageCalendar || usageAppointmentTags.size ? usageEvents.filter(event =>
      eventMatchesCalendar(calendarIndex, usageCalendar, event.id)
      && eventMatchesAppointmentTags(calendarIndex, usageCalendar, usageAppointmentTags, event.id, requireAllTags)) : usageEvents;
    const defaults = new Map(songs.map(song => [song.id, activeDefaultArrangementId(song)] as const));
    return buildWorshipSongUsage(events, today, period, upcoming, defaults, selection, scheduleServicePlan);
  }, [usageEvents, songs, today, selection, periodValue, upcoming, combined, customUsage, usageFrom, usageTo, usageRangeInvalid, calendarIndex, usageCalendar, usageAppointmentTags, requireAllTags]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const handledSongRequestId = useRef<number | null>(null);
  const [reportVersion, setReportVersion] = useState<{ songId: string; id: string | null; request: number }>();
  const [linkedSongId, setLinkedSongId] = useState(initialAgendaSong?.id ?? "");

  async function load(signal?: AbortSignal) {
    setLoading(true); setError("");
    try {
      const headers = { "x-department-id": departmentId };
      const [songResponse, planResponse] = await Promise.all([
        fetch(canManage ? "/api/worship/songs?includeArchived=true" : "/api/worship/songs", { headers, signal }),
        fetch("/api/service-plan-templates", { headers, signal }),

      ]);
      const [songData, planData] = await Promise.all([songResponse.json(), planResponse.json()]) as [WorshipSong[] | { error?: string }, ServicePlanTemplate[] | { error?: string }];
      if (!songResponse.ok || !Array.isArray(songData)) throw new Error(!Array.isArray(songData) ? songData.error ?? translate("events.worshipLoadFailed") : translate("events.worshipLoadFailed"));
      if (!planResponse.ok || !Array.isArray(planData)) throw new Error(!Array.isArray(planData) ? planData.error ?? translate("events.worshipLoadFailed") : translate("events.worshipLoadFailed"));
      setSongs(songData); setPlans(planData);
    } catch (cause) {
      if (!signal?.aborted) setError(localizedError(cause instanceof Error ? cause.message : "The worship library is unavailable."));
    } finally { if (!signal?.aborted) setLoading(false); }
  }

  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [departmentId, canManage]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(songCategoryPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => response.ok ? await response.json() as SongCategories : undefined)
      .then(result => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result?.categories)) {
          setSongCategoryAccess(undefined);
          setSongCategoryFilter("");
          return;
        }
        setSongCategoryAccess(result);
        setSongCategoryFilter(current => result?.categories.some(category => category.id === current) ? current : "");
      }).catch(() => { if (!controller.signal.aborted) setSongCategoryAccess(undefined); });
    return () => controller.abort();
  }, [departmentId, songCategoryRevision]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(songSourcePath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => response.ok ? await response.json() as SongSources : undefined)
      .then(result => {
        if (controller.signal.aborted) return;
        setSongSources(result);
        if (!result) return;
        const sources = new Map(result.sources.map(source => [source.id, source]));
        setSongs(current => current.map(song => ({ ...song, arrangements: song.arrangements.map(arrangement => {
          const source = arrangement.managedSource && sources.get(arrangement.managedSource.id);
          return source ? { ...arrangement, managedSource: source } : arrangement;
        }) })));
      }).catch(() => { if (!controller.signal.aborted) setSongSources(undefined); });
    return () => controller.abort();
  }, [departmentId, songSourceRevision]);

  useEffect(() => {
    const controller = new AbortController();
    setMarksFailed(false);
    void fetch("/api/worship/song-marks", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const result = await response.json() as { songIds?: string[] };
      if (!response.ok || !Array.isArray(result.songIds)) throw new Error();
      if (!controller.signal.aborted) setMarkedSongs(new Set(result.songIds));
    }).catch(() => {
      if (!controller.signal.aborted) {
        setMarkedSongs(undefined);
        setMarksFailed(true);
      }
    });
    return () => controller.abort();
  }, [departmentId, marksRevision]);

  useEffect(() => {
    if (!selectedSongId || selectedSongRequestId === undefined || loading || handledSongRequestId.current === selectedSongRequestId) return;
    const song = songs.find((item) => item.id === selectedSongId);
    if (song) {
      setTab("songs");
      setSearch(song.title);
      setCategoryFilter(""); setSongCategoryFilter(""); setTagFilter(""); setUsageFilter("all"); setUsagePeriod("all"); setUsageCalendar("");
      setKeyFilter(""); setSourceFilter(""); setBpmFilter(""); setMeterFilter(""); setAgendaOnly(false); setUsageAppointmentTags(new Set()); setRequireAllTags(false);
      setSongStatus(song.active ? "active" : "archived");
      setPracticeOnly(false); setMarkedOnly(false);
      setReportVersion(selectedArrangementId === undefined ? undefined :
        { songId: song.id, id: selectedArrangementId, request: selectedSongRequestId });
      setLinkedSongId(song.id);
    }
    handledSongRequestId.current = selectedSongRequestId;
    onSelectedSongHandled?.(selectedSongRequestId);
  }, [selectedSongId, selectedArrangementId, selectedSongRequestId, loading, songs, onSelectedSongHandled]);

  useEffect(() => {
    if (!directorySearch) return;
    setTab("songs");
    setSearch(directorySearch.query);
    setCategoryFilter(""); setSongCategoryFilter(""); setTagFilter(""); setUsageFilter("all"); setUsagePeriod("all"); setUsageCalendar("");
    setKeyFilter(""); setSourceFilter(""); setBpmFilter(""); setMeterFilter(""); setAgendaOnly(false); setUsageAppointmentTags(new Set()); setRequireAllTags(false);
    setSongStatus("active");
    setPracticeOnly(false); setMarkedOnly(false);
    setLinkedSongId("");
    setSongDraft(null);
    setPlanDraft(null);
    directorySearch.onHandled(directorySearch.requestId);
  }, [directorySearch]);

  const agendaSongs = useMemo(() => collectAgendaSongs(agenda?.timePlan ?? []), [agenda]);
  const planned = agenda && agendaOnly ? agendaSongs : undefined;
  const activeSongs = useMemo(() => {
    if (!planned) return songs.filter(song => songStatus === "all" || song.active === (songStatus === "active"));
    const byId = new Map(songs.map(song => [song.id, song]));
    return [...planned.keys()].flatMap(id => { const song = byId.get(id); return song ? [song] : []; });
  }, [songs, songStatus, planned]);
  const usage = useMemo(() => {
    if (songUsage && archivedUsage) {
      return matchingArrangementUsage(songUsage, new Map(activeSongs.map(song => [
        song.id, new Set(song.arrangements.filter(item => !item.active).map(item => item.id)),
      ] as const)));
    }
    if (!songUsage || selection === "unavailable" || !exactUsage || (!keyFilter && !sourceFilter && !bpmFilter && !meterFilter)) return songUsage;
    const allowed = new Map(activeSongs.map(song => [
      song.id, new Set(availableSongArrangements(song, planned?.get(song.id), keyFilter, sourceFilter, bpmFilter, meterFilter).map(item => item.id)),
    ] as const));
    return matchingArrangementUsage(songUsage, allowed);
  }, [songUsage, archivedUsage, selection, exactUsage, activeSongs, planned, keyFilter, sourceFilter, bpmFilter, meterFilter]);
  const arrangementFilters = useMemo(() => {
    const tempos = new Set<number>();
    const meters = new Set<string>();
    const keys = new Map<string, string>();
    const sources = new Map<string, string>();
    for (const song of activeSongs) {
      const options = availableSongArrangements(song, planned?.get(song.id));
      if (!options.length && requiresPlannedArrangement(planned?.get(song.id))) continue;
      for (const option of options.length ? options : [undefined]) {
        const bpm = option?.bpm ?? song.bpm;
        const meter = option?.timeSignature || song.timeSignature;
        if (bpm) tempos.add(bpm);
        if (meter) meters.add(meter);
      }
      const effectiveKeys = options.length ? options.map(option => option.key || song.defaultKey) : [song.defaultKey];
      for (const key of effectiveKeys) if (key?.trim()) keys.set(songFilterKey(key), key);
      for (const option of options) {
        const source = worshipArrangementSourceName(option);
        if (source.trim()) sources.set(songFilterKey(source), source);
      }
    }
    const byLabel = (a: [string, string], b: [string, string]) => a[1].localeCompare(b[1]);
    return { tempos: [...tempos].sort((a, b) => a - b), meters: [...meters].sort(), keys: [...keys].sort(byLabel), sources: [...sources].sort(byLabel) };
  }, [activeSongs, planned]);
  useEffect(() => {
    if (bpmFilter && !arrangementFilters.tempos.includes(Number(bpmFilter))) setBpmFilter("");
    if (meterFilter && !arrangementFilters.meters.includes(meterFilter)) setMeterFilter("");
    if (keyFilter && !arrangementFilters.keys.some(([key]) => key === keyFilter)) setKeyFilter("");
    if (sourceFilter && !arrangementFilters.sources.some(([source]) => source === sourceFilter)) setSourceFilter("");
  }, [arrangementFilters, keyFilter, sourceFilter, bpmFilter, meterFilter]);
  const categories = useMemo(() => songLabels(activeSongs, "categories"), [activeSongs]);
  const tags = useMemo(() => songLabels(activeSongs, "tags"), [activeSongs]);
  useEffect(() => {
    if (!categories.some(([key]) => key === categoryFilter)) setCategoryFilter("");
    if (!tags.some(([key]) => key === tagFilter)) setTagFilter("");
  }, [categories, tags, categoryFilter, tagFilter]);

  const songsMatchingOtherFilters = useMemo(() => {
    const value = labelKey(search.trim());
    return activeSongs.filter(song => {
      if (practiceOnly && !song.practiceRequested) return false;
      if (markedOnly && markedSongs && !markedSongs.has(song.id)) return false;
      if (categoryFilter && !song.categories?.some(label => labelKey(label) === categoryFilter)) return false;
      if (songCategoryFilter && !song.categoryIds?.includes(songCategoryFilter)) return false;
      if (!songMatchesArrangementFilters(song, keyFilter, sourceFilter, planned?.get(song.id), bpmFilter, meterFilter)) return false;
      if (usage && usageFilter !== "all" && usage.has(song.id) !== (usageFilter !== "unused")) return false;
      return !value || [song.title, song.authors, song.copyright, song.defaultKey, song.ccliNumber, ...(song.categories ?? []), ...(song.tags ?? []),
        ...availableSongArrangements(song, planned?.get(song.id), keyFilter, sourceFilter, bpmFilter, meterFilter).flatMap(arrangement => [arrangement.name, arrangement.key, worshipArrangementSourceName(arrangement), arrangement.managedSource?.shortCode]),
      ].some(field => field && labelKey(field).includes(value));
    });
  }, [activeSongs, search, categoryFilter, songCategoryFilter, keyFilter, sourceFilter, bpmFilter, meterFilter, planned, usage, usageFilter, practiceOnly, markedOnly, markedSongs]);

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const song of songsMatchingOtherFilters) {
      for (const key of new Set(song.tags?.map(labelKey))) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [songsMatchingOtherFilters]);
  const visibleTags = tags.filter(([key]) => tagCounts.has(key) || key === tagFilter);
  const songCountFormat = new Intl.NumberFormat(getActiveLanguage());
  const filteredSongs = useMemo(() => {
    const matches = songsMatchingOtherFilters.filter(song => !tagFilter || song.tags?.some(label => labelKey(label) === tagFilter));
    if (usage && !planned && usageOrder !== "name") matches.sort((left, right) => {
      const a = usage.get(left.id);
      const b = usage.get(right.id);
      if (!a || !b) return Number(Boolean(b)) - Number(Boolean(a)) || left.title.localeCompare(right.title);
      const order = usageOrder === "recent"
        ? (upcoming ? 1 : -1) * (a[0].eventDate.localeCompare(b[0].eventDate) || a[0].startTime.localeCompare(b[0].startTime))
        : b.length - a.length;
      return order || left.title.localeCompare(right.title);
    });
    return matches;
  }, [songsMatchingOtherFilters, tagFilter, planned, usage, usageOrder, upcoming]);

  const selectionLabel = archivedUsage ? archivedUsageLabels[getActiveLanguage()] : selection === "all" ? "" : selectionLabels[getActiveLanguage()][selection === "default" ? 0 : 1];
  const [usageExportLabel, ...usageHeaders] = usageExport[getActiveLanguage()];
  const [occurrenceLabel, ...occurrenceHeaders] = ({
    en: ["Export song occurrences", "Item number", "Run-sheet item", "Item date", "Item time", "Minutes"],
    de: ["Liedeinsätze exportieren", "Nummer", "Ablaufpunkt", "Datum des Einsatzes", "Uhrzeit", "Minuten"],
    fr: ["Exporter les occurrences des chants", "Numéro", "Élément du déroulé", "Date de passage", "Heure de passage", "Minutes"],
    it: ["Esporta le occorrenze dei brani", "Numero", "Voce della scaletta", "Data di esecuzione", "Ora di esecuzione", "Minuti"],
  })[getActiveLanguage()];
  function downloadSongUsage(occurrences = false) {
    if (!canManage || !usage || !filteredSongs.length) return;
    const rows = occurrences
      ? [[...usageHeaders, ...occurrenceHeaders], ...songOccurrenceRows(filteredSongs, usage)]
      : [usageHeaders, ...songUsageRows(filteredSongs, usage)];
    if (selectionLabel) {
      for (const row of rows.slice(1)) row[7] = [row[7], selectionLabel].filter(Boolean).join(" · ");
    }
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.href = url;
    link.download = occurrences ? "song-occurrences.csv" : upcoming ? "song-schedule.csv" : "song-usage.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const songPageScope = JSON.stringify([
    departmentId, agendaOnly, songStatus, search, categoryFilter, songCategoryFilter, tagFilter, keyFilter, sourceFilter, bpmFilter, meterFilter,
    practiceOnly, markedOnly, usageFilter, usageOrder, usagePeriod, usageFrom, usageTo,
    usageCalendar, [...usageAppointmentTags], requireAllTags,
  ]);
  const songPageCount = Math.ceil(filteredSongs.length / SONGS_PER_PAGE);
  const linkedSongIndex = linkedSongId ? filteredSongs.findIndex(song => song.id === linkedSongId) : -1;
  const requestedSongPage = songPagination.scope === songPageScope ? songPagination.index : 0;
  const songPage = linkedSongIndex >= 0
    ? Math.floor(linkedSongIndex / SONGS_PER_PAGE)
    : Math.min(requestedSongPage, Math.max(0, songPageCount - 1));
  const firstSongIndex = songPage * SONGS_PER_PAGE;
  const lastSongIndex = Math.min(firstSongIndex + SONGS_PER_PAGE, filteredSongs.length);

  useEffect(() => {
    setSongPagination(current => current.scope === songPageScope ? current : { scope: songPageScope, index: 0 });
  }, [songPageScope]);

  useEffect(() => {
    if (loading || tab !== "songs" || linkedSongIndex < 0) return;
    const target = document.getElementById(`worship-song-${linkedSongId}`);
    if (!target) return;
    target.scrollIntoView({ block: "center" });
    target.focus({ preventScroll: true });
    setSongPagination({ scope: songPageScope, index: songPage });
    setLinkedSongId("");
  }, [loading, tab, linkedSongId, linkedSongIndex, songPageScope, songPage, songDraft]);

  function updateArrangement(index: number, patch: Partial<ArrangementDraft>) {
    setSongDraft((current) => current ? { ...current, arrangements: current.arrangements.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) } : current);
  }

  async function saveSong(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!songDraft) return;
    setBusy(true);
    try {
      const { id, categoriesText, tagsText, arrangements, defaultArrangementChanged, removedArrangements: _removed, ...body } = songDraft;
      const original = songs.find(song => song.id === id);
      const restoring = original?.active && original.arrangements.some(item =>
        !item.active && arrangements.some(current => current.id === item.id));
      // A reactivated arrangement may still be the stored default. Preserve the choice shown in the editor.
      const preferred = arrangements.find(item => item.isDefault) ?? arrangements[0];
      const savedArrangements = arrangements.map((item) => {
        const { durationText, isDefault, ...details } = item;
        const arrangement = { ...details, ...((restoring ? item === preferred : defaultArrangementChanged && isDefault) ? { isDefault: true } : {}) };
        if (durationText === undefined) return arrangement;
        const durationSeconds = parseArrangementDuration(durationText);
        if (durationSeconds === undefined) throw new Error(translate("events.arrangementDurationInvalid"));
        return { ...arrangement, durationSeconds };
      });
      const response = await fetch(id ? `/api/worship/songs/${id}` : "/api/worship/songs", { method: id ? "PUT" : "POST", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken }, body: JSON.stringify({ ...body, bpm: body.bpm ?? null,
        timeSignature: body.timeSignature ?? null, ccliNumber: body.ccliNumber || null,
        categories: splitSongLabels(categoriesText), tags: splitSongLabels(tagsText), arrangements: savedArrangements }) });
      const result = await response.json() as WorshipSong | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? translate("events.worshipLoadFailed") : translate("events.worshipLoadFailed"));
      setSongs((current) => [...current.filter((item) => item.id !== result.id), result].sort((a, b) => a.title.localeCompare(b.title)));
      setSongDraft(null); onChanged(); onNotice(localizedError(id ? "Song updated." : "Song saved."));
    } catch (cause) { onNotice(localizedError(cause instanceof Error ? cause.message : "Could not save this song.")); }
    finally { setBusy(false); }
  }

  async function toggleSongMark(song: WorshipSong) {
    if (!markedSongs || markSaving || busy || !song.active) return;
    const shouldMark = !markedSongs.has(song.id);
    setMarkSaving(true);
    try {
      const response = await fetch("/api/worship/song-marks/" + encodeURIComponent(song.id), {
        method: shouldMark ? "PUT" : "DELETE",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken },
      });
      if (!response.ok) throw new Error();
      setMarkedSongs(current => {
        const next = new Set(current);
        if (shouldMark) next.add(song.id);
        else next.delete(song.id);
        return next;
      });
    } catch {
      onNotice(translate("events.worshipMarkSaveFailed"));
    } finally { setMarkSaving(false); }
  }

  async function archiveSong(song: WorshipSong) {
    if (!window.confirm(`${translate("events.archiveSong")}: ${song.title}?`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/worship/songs/${song.id}`, { method: "DELETE", headers: { "x-department-id": departmentId } });
      const result = await response.json() as { archived?: true; error?: string };
      if (!response.ok || !result.archived) throw new Error(result.error ?? translate("events.worshipLoadFailed"));
      setSongs(current => current.map(item => item.id === song.id ? { ...item, active: false } : item));
      setSongDraft(null); setMarkedSongs(undefined); setMarksRevision(current => current + 1); onChanged(); onNotice(localizedError("Song archived."));
    } catch (cause) { onNotice(localizedError(cause instanceof Error ? cause.message : "The worship library is unavailable.")); }
    finally { setBusy(false); }
  }

  async function restoreSong(song: WorshipSong) {
    setBusy(true);
    try {
      const response = await fetch(`/api/worship/songs/${song.id}/restore`, { method: "POST", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken } });
      const result = await response.json() as { restored?: true; error?: string };
      if (!response.ok || !result.restored) throw new Error(result.error ?? translate("events.worshipLoadFailed"));
      setSongs(current => current.map(item => item.id === song.id ? { ...item, active: true } : item));
      setMarkedSongs(undefined); setMarksRevision(current => current + 1); onChanged(); onNotice(translate("events.songRestored"));
    } catch (cause) { onNotice(localizedError(cause instanceof Error ? cause.message : "The worship library is unavailable.")); }
    finally { setBusy(false); }
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!planDraft) return;
    setBusy(true);
    try {
      const { id, calendarId, revision, ...body } = planDraft;
      const priorCalendar = id ? plans.find(plan => plan.id === id)?.calendarId : undefined;
      const response = await fetch(id ? `/api/service-plan-templates/${id}` : "/api/service-plan-templates", {
        method: id ? "PUT" : "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ ...body, ...(calendarId === priorCalendar ? {} : { calendarId: calendarId ?? null }),
          ...(id && revision ? { expectedRevision: revision } : {}), items: withoutSourceOffsets(body.items) }),
      });
      const result = await response.json() as ServicePlanTemplate | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? translate("events.worshipLoadFailed") : translate("events.worshipLoadFailed"));
      setPlans((current) => [...current.filter((item) => item.id !== result.id), result].sort((a, b) => a.name.localeCompare(b.name)));
      setPlanDraft(null); onChanged(); onNotice(localizedError(id ? "Service-plan template updated." : "Service-plan template saved."));
    } catch (cause) { onNotice(localizedError(cause instanceof Error ? cause.message : "Could not save this service plan.")); }
    finally { setBusy(false); }
  }

  async function archivePlan(plan: ServicePlanTemplate) {
    if (!window.confirm(`${translate("events.archiveTemplate")}: ${plan.name}?`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/service-plan-templates/${plan.id}`, { method: "DELETE", headers: { "x-department-id": departmentId } });
      const result = await response.json() as { archived?: true; error?: string };
      if (!response.ok || !result.archived) throw new Error(result.error ?? translate("events.worshipLoadFailed"));
      setPlans((current) => current.filter((item) => item.id !== plan.id)); setPlanDraft(null); onChanged(); onNotice(localizedError("Service-plan template archived."));
    } catch (cause) { onNotice(localizedError(cause instanceof Error ? cause.message : "Service-plan templates are unavailable.")); }
    finally { setBusy(false); }
  }

  function updatePlanItem(index: number, patch: Partial<ServicePlanItem>) {
    setPlanDraft((current) => {
      if (!current) return current;
      const items = current.items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item);
      return { ...current, items: Object.prototype.hasOwnProperty.call(patch, "durationMinutes") ? withoutSourceOffsets(items) : items };
    });
  }

  function movePlanItem(index: number, target: number) {
    setPlanDraft((current) => {
      if (!current || !current.items[index] || !current.items[target]) return current;
      const items = [...current.items];
      [items[index], items[target]] = [items[target], items[index]];
      return { ...current, items: normalizeServicePlanTiming(current.items, items) };
    });
  }

  function removePlanItem(index: number) {
    setPlanDraft((current) => current ? { ...current, items: normalizeServicePlanTiming(current.items, current.items.filter((_, itemIndex) => itemIndex !== index)) } : current);
  }

  function updatePlanPosition(index: number, name: string, catalogRole?: ServiceStaffingRole | null) {
    setPlanDraft((current) => {
      if (!current) return current;
      const positions = current.positions.map((item, itemIndex) => itemIndex === index ? { ...item, name, ...(catalogRole !== undefined ? { staffingRoleId: catalogRole?.id } : {}), ...(catalogRole ? { category: catalogRole.category } : {}) } : item);
      return { ...current, positions, items: updateServicePlanRoleReference(current.items, positions, current.positions[index]?.name, name) };
    });
  }

  function removePlanPosition(index: number) {
    setPlanDraft((current) => {
      if (!current) return current;
      const positions = current.positions.filter((_, itemIndex) => itemIndex !== index);
      return { ...current, positions, items: updateServicePlanRoleReference(current.items, positions, current.positions[index]?.name) };
    });
  }

  function setTemplateStaffingCount(role: ServiceStaffingRole, count: number) {
    setPlanDraft(current => {
      if (!current) return current;
      const positions = updateStaffingSlotCount(current.positions, role, count);
      if (positions === current.positions) return current;
      const items = current.positions.filter(position => position.staffingRoleId === role.id)
        .reduce((plan, position) => updateServicePlanRoleReference(plan, positions, position.name), current.items);
      return { ...current, positions, items };
    });
  }

  return <div className="modal-backdrop worship-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="modal worship-modal" role="dialog" aria-modal="true" aria-labelledby="worship-title">
      <div className="modal-heading"><div><span className="eyebrow">{translate("events.worshipLibrary")}</span><h2 id="worship-title">{translate("events.worshipLibrary")}</h2><p>{translate("events.songCatalogHelp")}</p></div><button className="icon-button" type="button" aria-label={translate("events.close")} onClick={onClose}><X size={19} /></button></div>
      <div className="filter-tabs worship-tabs" role="tablist" aria-label={translate("events.worshipLibrary")}>
        <button className={tab === "songs" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={tab === "songs"} onClick={() => { setTab("songs"); setSongDraft(null); setPlanDraft(null); }}>{translate("events.songCatalog")} <span>{songs.filter(song => song.active).length}</span></button>
        <button className={tab === "plans" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={tab === "plans"} onClick={() => { setTab("plans"); setSongDraft(null); setPlanDraft(null); }}>{translate("events.servicePlanTemplates")} <span>{plans.length}</span></button>
      </div>
      {error && <p className="user-access-feedback user-access-feedback-error" role="alert">{error}</p>}
      {loading ? <p className="community-empty">{translate("events.loadingWorship")}</p> : tab === "songs" ? <div className="worship-content">
        <div className="worship-toolbar"><label className="search-field"><Search size={16} /><input aria-label={translate("events.searchSongs")} placeholder={translate("events.searchSongs")} value={search} onChange={(event) => setSearch(event.target.value)} /></label>{canManage && <button className="button button-primary" type="button" onClick={() => setSongDraft(emptySong())}><Plus size={15} />{translate("events.addSong")}</button>}</div>
        {canManage && onOpenCcliReport && !songDraft && !songCategoryEditorOpen &&
          <button className="button button-secondary" type="button" onClick={onOpenCcliReport}>
            {{ en: "CCLI usage report", de: "CCLI-Nutzungsbericht", fr: "Rapport d’utilisation CCLI", it: "Rapporto di utilizzo CCLI" }[getActiveLanguage()]}
          </button>}
        {songCategoryAccess?.canManage && !songDraft && <>
          <button className="button button-secondary" type="button" aria-expanded={songCategoryEditorOpen}
            onClick={() => setSongCategoryEditorOpen(current => !current)}>{translate("events.songCategorySettings")}</button>
          {songCategoryEditorOpen && <WorshipSongCategories departmentId={departmentId} csrfToken={csrfToken}
            categories={songCategoryAccess.categories} enabled={songCategoryAccess.enabled}
            onChanged={() => setSongCategoryRevision(current => current + 1)}
            onPolicyChanged={enabled => {
              setSongCategoryAccess(current => current && { ...current, enabled });
              if (!enabled) setSongCategoryFilter("");
              void load(); void reloadQualifications();
              onChanged();
            }} />}
        </>}
        {songSources?.canManage && !songDraft && <>
          <button className="button button-secondary" type="button" aria-expanded={songSourceEditorOpen}
            onClick={() => setSongSourceEditorOpen(current => !current)}>{translate("events.songSourceSettings")}</button>
          {songSourceEditorOpen && <WorshipSongSources departmentId={departmentId} csrfToken={csrfToken}
            sources={songSources.sources} onChanged={() => { setSongSourceRevision(current => current + 1); onChanged(); }} />}
        </>}
        {planned && initialAgendaSong && !loading && !songDraft && !songs.some(song => song.id === initialAgendaSong.id &&
          (!initialAgendaSong.arrangementId || song.arrangements.some(option => option.id === initialAgendaSong.arrangementId))) &&
          <p role="status">{translate("events.agendaSongUnavailable")}</p>}
        {agenda && !songDraft && <label className="qualification-manager-active">
          <input type="checkbox" checked={agendaOnly} onChange={event => setAgendaOnly(event.target.checked)} />
          {translate("events.agendaSongsFor").replace("{event}", agenda.title)}
        </label>}
        {canManage && !songDraft && !planned && <label>{translate("events.songStatus")}<select value={songStatus} onChange={event => {
          const status = event.target.value;
          setSongStatus(status === "all" || status === "archived" ? status : "active");
          setLinkedSongId("");
        }}>
          <option value="active">{translate("events.activeSongs")}</option>
          <option value="archived">{translate("events.archivedSongs")}</option>
          <option value="all">{translate("events.allSongs")}</option>
        </select></label>}
        {!songDraft && <div className="worship-song-filters">
          {songCategoryAccess?.enabled && songCategoryAccess.categories.length > 0 && <label>{translate("events.songAccessCategories")}
            <select value={songCategoryFilter} onChange={event => setSongCategoryFilter(event.target.value)}>
              <option value="">{translate("events.allSongs")}</option>
              {songCategoryAccess.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>}
          <label className="qualification-manager-active"><input type="checkbox" checked={showAllArrangements}
            onChange={event => setShowAllArrangements(event.currentTarget.checked)} />{translate("events.worshipShowAllArrangements")}</label>
          <label className="qualification-manager-active"><input type="checkbox" checked={practiceOnly}
            onChange={event => setPracticeOnly(event.currentTarget.checked)} />{translate("events.worshipPracticeOnly")}</label>
          {markedSongs && <label className="qualification-manager-active"><input type="checkbox" checked={markedOnly}
            onChange={event => setMarkedOnly(event.currentTarget.checked)} />{translate("events.worshipMarkedOnly")}</label>}
          {marksFailed && <p role="status">{translate("events.worshipMarksUnavailable")}{" "}
            <button className="button button-quiet" type="button" onClick={() => setMarksRevision(current => current + 1)}>{translate("events.tryAgain")}</button>
          </p>}
        </div>}
        {!songDraft && (categories.length > 0 || tags.length > 0 || arrangementFilters.keys.length > 0 || arrangementFilters.sources.length > 0 || arrangementFilters.tempos.length > 0 || arrangementFilters.meters.length > 0) && <div className="form-row">
          {categories.length > 0 && <label>{translate("events.songCategories")}<select value={categoryFilter} onChange={event => {
            setCategoryFilter(event.target.value); setLinkedSongId("");
          }}><option value="">{translate("events.allSongCategories")}</option>
            {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>}
          {visibleTags.length > 0 && <label>{translate("events.songTags")}<select value={tagFilter} onChange={event => {
            setTagFilter(event.target.value); setLinkedSongId("");
          }}><option value="">{translate("events.allSongTags")}</option>
            {visibleTags.map(([key, label]) => <option key={key} value={key}>{label} ({songCountFormat.format(tagCounts.get(key) ?? 0)})</option>)}
          </select></label>}
          {arrangementFilters.keys.length > 0 && <label>{translate("events.songKeyFilter")}<select value={keyFilter} onChange={event => setKeyFilter(event.target.value)}>
            <option value="">{translate("events.allSongKeys")}</option>
            {arrangementFilters.keys.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>}
          {arrangementFilters.tempos.length > 0 && <label>{translate("events.arrangementTempo")}<select value={bpmFilter} onChange={event => setBpmFilter(event.target.value)}>
            <option value="">{{ en: "All tempos", de: "Alle Tempi", fr: "Tous les tempos", it: "Tutti i tempi" }[getActiveLanguage()]}</option>
            {arrangementFilters.tempos.map(bpm => <option key={bpm} value={bpm}>{bpm} BPM</option>)}
          </select></label>}
          {arrangementFilters.meters.length > 0 && <label>{translate("events.arrangementMeter")}<select value={meterFilter} onChange={event => setMeterFilter(event.target.value)}>
            <option value="">{{ en: "All time signatures", de: "Alle Taktarten", fr: "Toutes les mesures", it: "Tutte le indicazioni di tempo" }[getActiveLanguage()]}</option>
            {arrangementFilters.meters.map(meter => <option key={meter}>{meter}</option>)}
          </select></label>}
          {arrangementFilters.sources.length > 0 && <label>{translate("events.arrangementSource")}<select value={sourceFilter} onChange={event => setSourceFilter(event.target.value)}>
            <option value="">{translate("events.allSongSources")}</option>
            {arrangementFilters.sources.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>}
        </div>}
        {!songDraft && usageEvents && <div className="form-row">
          {(keyFilter || sourceFilter || bpmFilter || meterFilter) && <label className="qualification-manager-active">
            <input type="checkbox" disabled={archivedUsage || selection === "unavailable"} checked={!archivedUsage && selection !== "unavailable" && exactUsage} onChange={event => setExactUsage(event.currentTarget.checked)} />
            {exactUsageLabels[getActiveLanguage()]}
          </label>}
          <EventCalendarFilter index={calendarIndex} value={usageCalendar} onChange={next => {
              setUsageCalendar(next);
              setUsageAppointmentTags(current => scopedTags(calendarIndex, next, current));
            }} songUsage />
          <AppointmentTagFilter index={calendarIndex} calendar={usageCalendar} value={usageAppointmentTags} onChange={setUsageAppointmentTags} requireAll={requireAllTags} setRequireAll={setRequireAllTags} songUsage />
          <label>{translate("events.songUsagePeriod")}<select value={usagePeriod} onChange={event => {
            if (event.target.value !== "combined" && event.target.value.startsWith("next-") !== upcoming) { setUsageFrom(""); setUsageTo(""); }
            if (usageFilter === "default" && !event.target.value.startsWith("next-") && event.target.value !== "combined") setUsageFilter("all");
            setUsagePeriod(event.target.value);
          }}>
            <option value="all">{translate("events.songUsageAllPast")}</option><option value="90">{translate("events.songUsage90")}</option>
            <option value="365">{translate("events.songUsage365")}</option>
            <option value="custom">{translate("events.songUsageCustom")} · {translate("events.songUsageAllPast")}</option>
            <option value="combined">{rangeLabels[0]}</option>
            <option value="next-all">{future[0]}</option><option value="next-30">{future[1]}</option>
            <option value="next-90">{future[2]}</option><option value="next-custom">{future[3]}</option>
          </select></label>
          <label>{translate("events.songUsage")}<select disabled={usageRangeInvalid} value={usageFilter} onChange={event => { setUsageFilter(event.target.value); setLinkedSongId(""); }}>
            <option value="all">{translate("events.songUsageAny")}</option><option value="used">{(combined || upcoming ? future[4] : translate("events.songUsageScheduled"))}</option>
            <option value="unused">{(combined || upcoming ? future[5] : translate("events.songUsageUnused"))}</option>
            {(upcoming || combined) && <option value="default">{selectionLabels[getActiveLanguage()][0]}</option>}
            {canManage && <option value="archived">{archivedUsageLabels[getActiveLanguage()]}</option>}
            <option value="unavailable">{selectionLabels[getActiveLanguage()][1]}</option>
          </select></label>
          {!planned && <label>{translate("events.songUsageOrder")}<select disabled={usageRangeInvalid} value={usageOrder} onChange={event => setUsageOrder(event.target.value)}>
            <option value="name">{translate("events.songTitle")}</option><option value="most">{translate("events.songUsageMost")}</option>
            <option value="recent">{(combined ? rangeLabels[2] : upcoming ? future[6] : translate("events.songUsageRecent"))}</option>
          </select></label>}
          {canManage && <button type="button" className="button button-secondary" disabled={!usage || !filteredSongs.length}
            onClick={() => downloadSongUsage()}>{upcoming ? future[8] : usageExportLabel}</button>}
          {canManage && <button type="button" className="button button-secondary song-occurrence-export"
            disabled={!usage || !filteredSongs.some(song => usage.has(song.id))}
            onClick={() => downloadSongUsage(true)}>{occurrenceLabel}</button>}
        </div>}
        {!songDraft && usageEvents && customUsage && <>
          <div className="form-row">
            <label>{translate("events.songUsageFrom")}<input type="date" min={upcoming ? today : undefined} value={usageFrom} onChange={event => setUsageFrom(event.currentTarget.value)}
              aria-invalid={usageRangeInvalid} aria-describedby={usageRangeInvalid ? "song-usage-range-error" : undefined} /></label>
            <label>{translate("events.songUsageTo")}<input type="date" min={upcoming ? today : undefined} value={usageTo} onChange={event => setUsageTo(event.currentTarget.value)}
              aria-invalid={usageRangeInvalid} aria-describedby={usageRangeInvalid ? "song-usage-range-error" : undefined} /></label>
          </div>
          {usageRangeInvalid && <p id="song-usage-range-error" role="alert" className="user-access-feedback user-access-feedback-error">{outsidePeriod
            ? outsidePeriodLabels[getActiveLanguage()] : translate("events.songUsageRangeInvalid")}</p>}
          {outsidePeriod && <button type="button" className="button button-secondary" onClick={() => setUsagePeriod("combined")}>{rangeLabels[0]}</button>}
        </>}
        {songDraft && canManage ? <form className="worship-editor" onSubmit={(event) => void saveSong(event)}>
          <div className="worship-editor-heading"><h3>{songDraft.id ? translate("events.songTitle") : translate("events.addSong")}</h3><button className="icon-button" type="button" aria-label={translate("events.close")} onClick={() => setSongDraft(null)}><X size={17} /></button></div>
          {canLookupSongSelect && <SongSelectLookup key={departmentId + ":" + (songDraft.id ?? "new")} departmentId={departmentId}
            title={songDraft.title} ccliNumber={songDraft.ccliNumber} onUse={metadata => setSongDraft(current => current && { ...current, ...metadata })} />}
          <div className="form-row"><label>{translate("events.songTitle")}<input required maxLength={200} value={songDraft.title} onChange={(event) => setSongDraft((current) => current ? { ...current, title: event.target.value } : current)} /></label><label>{translate("events.authors")}<input maxLength={500} value={songDraft.authors ?? ""} onChange={(event) => setSongDraft((current) => current ? { ...current, authors: event.target.value } : current)} /></label><label>{translate("events.defaultKey")}<input maxLength={16} value={songDraft.defaultKey ?? ""} onChange={(event) => setSongDraft((current) => current ? { ...current, defaultKey: event.target.value } : current)} /></label></div>
          <div className="form-row">
            <label>Tempo (BPM)<input type="number" min={1} max={400} step={1} value={songDraft.bpm ?? ""} onChange={(event) => { const bpm = event.currentTarget.valueAsNumber; setSongDraft((current) => current ? { ...current, bpm: Number.isFinite(bpm) ? bpm : undefined } : current); }} /></label>
            <label>Time signature<input placeholder="4/4" maxLength={5} pattern="(?:[1-9]|[1-5][0-9]|6[0-4])/(?:1|2|4|8|16|32|64)" value={songDraft.timeSignature ?? ""} onChange={(event) => { const timeSignature = event.currentTarget.value; setSongDraft((current) => current ? { ...current, timeSignature: timeSignature || undefined } : current); }} /></label>
          </div>
          <div className="form-row">
            <label>{translate("events.ccliNumber")}<input inputMode="numeric" maxLength={12} pattern="[1-9][0-9]{0,11}"
              value={songDraft.ccliNumber ?? ""} onChange={event => setSongDraft(current => current && { ...current, ccliNumber: event.target.value })} /></label>
            {songCategoryAccess?.categories.some(category => category.canEdit) && <fieldset className="worship-song-category-choices">
              <legend>{translate("events.songAccessCategories")}</legend>
              {songCategoryAccess.categories.filter(category => category.canEdit).map(category => <label key={category.id}>
                <input type="checkbox" checked={songDraft.categoryIds?.includes(category.id) ?? false}
                  onChange={event => {
                    const checked = event.target.checked;
                    setSongDraft(current => current && { ...current, categoryIds: checked
                      ? [...current.categoryIds ?? [], category.id] : (current.categoryIds ?? []).filter(id => id !== category.id) });
                  }} /> {category.name}
              </label>)}
            </fieldset>}
            <label>{translate("events.songCategories")}<input maxLength={1240} value={songDraft.categoriesText}
              onChange={event => setSongDraft(current => current && { ...current, categoriesText: event.target.value })} /></label>
            <label>{translate("events.songTags")}<input maxLength={1240} value={songDraft.tagsText}
              onChange={event => setSongDraft(current => current && { ...current, tagsText: event.target.value })} /></label>
          </div>
          <p className="worship-license-notice">{translate("events.songLabelHelp")}</p>
          <label>{translate("events.songCopyright")}<input maxLength={500} value={songDraft.copyright ?? ""}
            onChange={event => {
              const copyright = event.currentTarget.value;
              setSongDraft(current => current ? { ...current, copyright } : current);
            }} /></label>
          <label className="qualification-manager-active"><input type="checkbox" checked={songDraft.practiceRequested ?? false} onChange={event => {
            const practiceRequested = event.currentTarget.checked;
            setSongDraft(current => current ? { ...current, practiceRequested } : current);
          }} />{translate("events.worshipFlagForPractice")}</label>
          <label>{translate("events.songNotes")}<textarea rows={2} maxLength={2000} value={songDraft.notes ?? ""} onChange={(event) => setSongDraft((current) => current ? { ...current, notes: event.target.value } : current)} /></label>
          <div className="worship-section-heading"><strong>{translate("events.arrangements")}</strong><button className="button button-secondary" type="button" disabled={songDraft.arrangements.length >= 40} onClick={() => setSongDraft((current) => current ? { ...current, arrangements: [...current.arrangements, { name: "", active: true }] } : current)}><Plus size={14} />{translate("events.addArrangement")}</button></div>
          {songDraft.arrangements.map((arrangement, index) => <fieldset className="worship-editor" key={arrangement.id ?? index}>
            <legend>{translate("events.arrangement")} {index + 1}</legend>
            <label className="qualification-manager-active">
              <input type="radio" name="defaultArrangement" checked={arrangement.isDefault === true
                || (index === 0 && !songDraft.arrangements.some(candidate => candidate.isDefault))}
                onChange={() => setSongDraft(current => current && { ...current, defaultArrangementChanged: true,
                  removedArrangements: current.removedArrangements?.map(entry => ({ ...entry, item: { ...entry.item, isDefault: undefined } })),
                  arrangements: current.arrangements.map((candidate, choice) => ({ ...candidate, isDefault: index === choice || undefined })) })} />
              {translate("events.worshipDefaultArrangement")}
            </label>
            <div className="form-row">
              <label>{translate("events.arrangementName")}<input required maxLength={160} value={arrangement.name} onChange={event => updateArrangement(index, { name: event.target.value })} /></label>
              <label>{translate("events.defaultKey")}<input maxLength={16} value={arrangement.key ?? ""} onChange={event => updateArrangement(index, { key: event.target.value })} /></label>
              {!!songSources?.sources.length && <label>{translate("events.songManagedSource")}
                <select value={arrangement.managedSourceId ?? ""} onChange={event =>
                  updateArrangement(index, { managedSourceId: event.target.value || null })}>
                  <option value="">{translate("events.songSourceNone")}</option>
                  {songSources.sources.map(source => <option key={source.id} value={source.id}>
                    {source.name}{source.shortCode ? " · " + source.shortCode : ""}
                  </option>)}
                </select>
              </label>}
              <label>{translate("events.arrangementSource")}<input maxLength={160} value={arrangement.source ?? ""} onChange={event => updateArrangement(index, { source: event.target.value })} /></label>
            </div>
            <div className="form-row">
              <label>{translate("events.arrangementTempo")}<input type="number" min={1} max={400} step={1} value={arrangement.bpm ?? ""}
                onChange={event => updateArrangement(index, { bpm: event.currentTarget.value ? event.currentTarget.valueAsNumber : null })} /></label>
              <label>{translate("events.arrangementMeter")}<input placeholder="4/4" maxLength={5} pattern="(?:[1-9]|[1-5][0-9]|6[0-4])/(?:1|2|4|8|16|32|64)" value={arrangement.timeSignature ?? ""}
                onChange={event => updateArrangement(index, { timeSignature: event.currentTarget.value || null })} /></label>
              <label>{translate("events.arrangementDuration")}<input maxLength={7} placeholder="4:30"
                value={arrangement.durationText ?? formatArrangementDuration(arrangement.durationSeconds)}
                onChange={event => updateArrangement(index, { durationText: event.currentTarget.value })} /></label>
            </div>
            <div className="form-row">
              <label>{translate("events.chartLink")}<input type="url" maxLength={2048} placeholder="https://" value={arrangement.chartUrl ?? ""} onChange={event => updateArrangement(index, { chartUrl: event.target.value })} /></label>
              <label>{translate("events.audioLink")}<input type="url" maxLength={2048} placeholder="https://" value={arrangement.audioUrl ?? ""} onChange={event => updateArrangement(index, { audioUrl: event.target.value })} /></label>
              <button className="button button-secondary" type="button" onClick={() => setSongDraft(current => current && { ...current,
                removedArrangements: [...(current.removedArrangements ?? []), { index, item: current.arrangements[index] }],
                arrangements: current.arrangements.filter((_, itemIndex) => itemIndex !== index) })}><Trash2 size={14} />{translate("events.removeArrangement")}</button>
            </div>
            {arrangement.id && <WorshipProjectionFiles key={arrangement.id} arrangementId={arrangement.id} departmentId={departmentId} csrfToken={csrfToken} />}
            {arrangement.id && arrangement.active && filePermissions?.canUpload
              && songs.some(song => song.id === songDraft.id && song.active && song.canEdit !== false)
              && <WorshipFiles key={"arrangement-files:" + arrangement.id} target="arrangements" id={arrangement.id} {...filePermissions} />}
          </fieldset>)}
          {songDraft.id && <ArchivedArrangements song={songs.find(song => song.id === songDraft.id)} draft={songDraft}
            restore={({ managedSource, ...item }) => setSongDraft(current => {
              if (!current || current.id !== songDraft.id || current.arrangements.length >= 40 ||
                  current.arrangements.some(existing => existing.id === item.id)) return current;
              return { ...current, arrangements: [...current.arrangements, { ...item, active: true, managedSourceId: managedSource?.id }] };
            })} />}
          <ArrangementUndo draft={songDraft} undo={choice => setSongDraft(current => undoArrangementRemoval(current, choice))} />
          {songDraft.id && <ArrangementImpact departmentId={departmentId} catalog={songs} plans={plans} song={songs.find(song => song.id === songDraft.id)} draft={songDraft} events={usageEvents} today={today} />}
          <p className="worship-license-notice">{translate("events.linkLicenseNotice")}</p><div className="form-actions">{songDraft.id && <button className="button button-danger" type="button" disabled={busy || markSaving} onClick={() => { const current = songs.find((song) => song.id === songDraft.id); if (current) void archiveSong(current); }}><Trash2 size={14} />{translate("events.archiveSong")}</button>}<button className="button button-secondary" type="button" onClick={() => setSongDraft(null)}>{translate("events.cancel")}</button><button className="button button-primary" type="submit" disabled={busy}>{translate("events.saveSong")}</button></div>
        </form> : usageRangeInvalid ? null : <div className="worship-list">{filteredSongs.slice(firstSongIndex, lastSongIndex).map((song) => {
          const history = usage?.get(song.id) ?? [];
          const canEditSong = canManage && song.canEdit !== false;
          const songFiles = song.active && filePermissions ? { ...filePermissions, canManage: canEditSong, canUpload: canEditSong && filePermissions.canUpload } : undefined;
          const songComments = song.active ? { departmentId, csrfToken, canManage: canEditSong } : undefined;
          const accessCategories = songCategoryAccess?.categories.filter(category => song.categoryIds?.includes(category.id)).map(category => category.name) ?? [];
          return <article id={`worship-song-${song.id}`} tabIndex={-1} className="worship-list-item" key={song.id}><div className="worship-list-icon"><Music2 size={18} /></div><div className="worship-list-info"><strong>{song.title}</strong>{!song.active && <small>{translate("events.songArchivedStatus")}</small>}{(song.authors || song.ccliNumber) && <small>{[song.authors, song.ccliNumber && `CCLI #${song.ccliNumber}`].filter(Boolean).join(" · ")}</small>}
          {song.copyright && <small>{translate("events.songCopyright")} · {song.copyright}</small>}
          {song.practiceRequested && <small>{translate("events.worshipForPractice")}</small>}
          {templateIndex.has(song.id) && <details className="song-template-usage">
            <summary>{translate("events.servicePlanTemplates")} · {templateIndex.get(song.id)?.length}</summary>
            {templateIndex.get(song.id)?.map(({ plan, indices }) => <div key={plan.id}>
              <strong data-no-translate>{plan.name}</strong>
              {indices.map(index => {
                const item = plan.items[index];
                const arrangement = song.arrangements.find(candidate => candidate.id === (item.arrangementId ?? song.defaultArrangementId));
                const version = item.arrangementUnavailable || (item.arrangementId && !arrangement)
                  ? selectionLabels[getActiveLanguage()][1]
                  : [arrangement?.name, !item.arrangementId && translate("events.worshipDefaultArrangement"),
                    arrangement && !arrangement.active && translate("events.songArchivedStatus")].filter(Boolean).join(" · ");
                return <div key={index}><button type="button" className="button button-quiet" onClick={() => editPlan(plan, index)}>
                  <span data-no-translate>#{index + 1} · {item.title} · {version}</span>
                </button></div>;
              })}
            </div>)}
          </details>}
          {usage && (history.length ? <details onToggle={event => {
            if (event.currentTarget.open) setExpandedUsage(song.id);
            else setExpandedUsage(current => current === song.id ? undefined : current);
          }} open={expandedUsage === song.id}>
            <summary>{(combined ? rangeLabels[1] : upcoming ? future[7] : translate("events.songUsageCount")).replace("{count}", String(history.length))} · {formatUserDate(history[0].eventDate)}</summary>
            {expandedUsage === song.id && <ul>{history.map(event => <li key={event.id}><button className="button button-quiet" type="button"
              onClick={() => onOpenUsageEvent(event.id)}>{formatUserDate(event.eventDate)} {event.startTime} · {event.title}</button>
              <small data-no-translate>{[...usageArrangementNames(song, event), selectionLabel].filter(Boolean).join(" · ")}</small>
              <div className="event-duty-quick-filters">{event.cues.map(cue => {
                const version = cue.arrangementId && song.arrangements.find(option => option.id === cue.arrangementId)?.name;
                return <button type="button" className="button button-secondary song-usage-cue" key={cue.index}
                  onClick={() => onOpenUsageEvent(event.id, { index: cue.index, songId: song.id })}>
                  {translate("events.timePlan")} <bdi data-no-translate>#{cue.index + 1} · {cue.time && (cue.date === event.eventDate ? "" : formatUserDate(cue.date) + " ") + cue.time + " · "}{cue.title}{version && " · " + version}</bdi>
                </button>;
              })}</div></li>)}</ul>}
          </details> : <small>{(combined || upcoming ? future[5] : translate("events.songUsageUnused"))}</small>)}
          {!!song.categories?.length && <small>{translate("events.songCategories")} · {song.categories.join(", ")}</small>}
          {accessCategories.length > 0 && <small>{translate("events.songAccessCategories")} · {accessCategories.join(", ")}</small>}
          {!!song.tags?.length && <small>{translate("events.songTags")} · {song.tags.join(", ")}</small>}
          {songFiles && <WorshipFiles id={song.id} target="songs" {...songFiles} />}
          {songComments && <WorshipSongComments key={`${departmentId}:${song.id}`} songId={song.id} {...songComments} />}
          <SongArrangementDetails key={reportVersion?.songId === song.id ? reportVersion.request : "catalog"}
            song={song} planned={planned?.get(song.id)} initialArrangementId={reportVersion?.songId === song.id ? reportVersion.id :
              initialAgendaSong?.id === song.id ? initialAgendaSong.arrangementId : undefined} showAll={showAllArrangements} arrangements={availableSongArrangements(song, planned?.get(song.id), keyFilter, sourceFilter, bpmFilter, meterFilter)}
            files={songFiles} comments={songComments}
            churchToolsFiles={song.active && canViewChurchToolsArrangementFiles ? { departmentId, csrfToken } : undefined} />
          </div><div className="worship-song-actions">
            {song.active && markedSongs && <button className="button button-secondary" type="button" disabled={markSaving || busy}
              aria-pressed={markedSongs.has(song.id)} aria-label={`${translate("events.worshipMarkSong")} · ${song.title}`}
              onClick={() => void toggleSongMark(song)}>
              <Bookmark size={14} fill={markedSongs.has(song.id) ? "currentColor" : "none"} />{translate("events.worshipMarkSong")}
            </button>}
            {canEditSong && (song.active ? <button className="button button-secondary" type="button" onClick={() => setSongDraft(editSongDraft(song))}>{translate("events.editSong")}</button>
              : <button className="button button-secondary" type="button" disabled={busy || markSaving} onClick={() => void restoreSong(song)}>{translate("events.restoreSong")}</button>)}
          </div></article>;
        })}
          {filteredSongs.length === 0 && <p className="community-empty">{translate("events.noSongs")}</p>}
          {songPageCount > 1 && <nav className="worship-song-pagination" aria-label={translate("events.songPagination")}>
            <button className="button button-secondary" type="button" disabled={songPage === 0}
              onClick={() => setSongPagination({ scope: songPageScope, index: songPage - 1 })}>{translate("events.previousSongPage")}</button>
            <span role="status">{translate("events.songPageRange").replace("{first}", String(firstSongIndex + 1))
              .replace("{last}", String(lastSongIndex)).replace("{total}", String(filteredSongs.length))}</span>
            <button className="button button-secondary" type="button" disabled={songPage === songPageCount - 1}
              onClick={() => setSongPagination({ scope: songPageScope, index: songPage + 1 })}>{translate("events.nextSongPage")}</button>
          </nav>}
        </div>}
      </div> : <div className="worship-content">
        {canManage && <div className="worship-toolbar"><span>{translate("events.planTemplatesHelp")}</span><button className="button button-primary" type="button" onClick={() => setPlanDraft(emptyPlan())}><Plus size={15} />{translate("events.addTemplate")}</button></div>}
        {planDraft && canManage ? <form className="worship-editor" onSubmit={(event) => void savePlan(event)}>
          <div className="worship-editor-heading"><h3>{planDraft.id ? planDraft.name : translate("events.addTemplate")}</h3><button className="icon-button" type="button" aria-label={translate("events.close")} onClick={() => setPlanDraft(null)}><X size={17} /></button></div>
          <label>{translate("events.templateName")}<input required maxLength={160} value={planDraft.name} onChange={(event) => setPlanDraft((current) => current ? { ...current, name: event.target.value } : current)} /></label>
          <ServiceEventDefaultsFields departmentId={departmentId} contacts={contacts} value={planDraft.eventDefaults}
            onChange={eventDefaults => setPlanDraft(current => current && { ...current, eventDefaults })} />
          <label>{translate("events.templateDescription")}<textarea rows={2} maxLength={1000} value={planDraft.description ?? ""} onChange={(event) => setPlanDraft((current) => current ? { ...current, description: event.target.value } : current)} /></label>
          <div className="form-row">
            {(planCalendars.loading || planCalendars.calendars.length > 0 || planDraft.calendarId) && <label>{translate("events.templateCalendar")}
              <select value={planDraft.calendarId ?? ""} disabled={busy || planCalendars.loading} onChange={event => {
                const calendarId = event.target.value || null;
                setPlanDraft(current => current ? { ...current, calendarId } : current);
              }}>
                <option value="">{translate("events.templateAnyCalendar")}</option>
                {planDraft.calendarId && !planCalendars.calendars.some(calendar => calendar.id === planDraft.calendarId) && <option value={planDraft.calendarId}>
                  {translate("events.templateCalendarUnavailable")}
                </option>}
                {planCalendars.calendars.map(calendar => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}
              </select>
            </label>}
            <label>{translate("events.templateSermonSeries")}<input maxLength={160} value={planDraft.sermonSeries ?? ""} disabled={busy}
              onChange={event => { const sermonSeries = event.target.value; setPlanDraft(current => current ? { ...current, sermonSeries } : current); }} /></label>
          </div>
          {planCalendars.failed && <p role="status">{translate("events.templateCalendarsLoadFailed")} <button type="button" className="button button-secondary"
            onClick={planCalendars.retry}>{translate("events.tryAgain")}</button></p>}
          <div className="worship-section-heading"><strong>{translate("events.planPositions")}</strong><button className="button button-secondary" type="button" disabled={planDraft.positions.length >= 40} onClick={() => setPlanDraft((current) => current ? { ...current, positions: [...current.positions, { name: "" }] } : current)}><Plus size={14} />{translate("events.addPosition")}</button></div>
          <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <MissingRunSheetRoles template plan={planDraft.items} positions={planDraft.positions} catalog={staffingRoleCatalog}
              onChange={positions => setPlanDraft(current => current && { ...current, positions })}
              onRelink={items => setPlanDraft(current => current && { ...current, items })} />
          </fieldset>
          {qualificationFailure && <QualificationLoadAlert retry={reloadQualifications} />}
          <StaffingRoleSlotCounts roles={staffingRoles} positions={planDraft.positions} onApply={setTemplateStaffingCount} disabled={busy} />
          {planDraft.positions.map((position, index) => <div className="worship-position" key={index}><StaffingRolePicker roles={staffingRoles} selectedId={position.staffingRoleId} onChange={(role) => updatePlanPosition(index, role?.name ?? position.name, role)} /><input aria-label={translate("events.planPositions")} required maxLength={80} value={position.name} onChange={(event) => updatePlanPosition(index, event.target.value)} /><input aria-label="Role category" maxLength={80} placeholder="Optional category" value={position.category ?? ""} onChange={(event) => setPlanDraft((current) => current ? { ...current, positions: current.positions.map((item, itemIndex) => itemIndex === index ? { ...item, category: event.target.value } : item) } : current)} />{(qualifications.some(item => item.active) || !!position.qualificationIds?.length) && <div className="worship-position-qualifications">
              {({ en: "Required qualifications", de: "Erforderliche Qualifikationen", fr: "Qualifications requises", it: "Qualifiche richieste" })[getActiveLanguage()]}
              <RoleQualificationPicker role={position.name || "#" + (index + 1)} required={position.qualificationIds ?? []}
                ready={qualificationFailure === false} qualifications={qualifications}
                onChange={qualificationIds => setPlanDraft(current => current ? { ...current, positions: current.positions.map((item, i) =>
                  i === index ? { ...item, qualificationIds } : item) } : current)} />
            </div>}<button className="community-row-action community-row-delete" type="button" aria-label={translate("events.remove")} onClick={() => removePlanPosition(index)}><Trash2 size={14} /></button>
            <label className="worship-position-swap"><input type="checkbox" checked={position.swapAllowed !== false}
              onChange={(event) => setPlanDraft((current) => current ? { ...current, positions: current.positions.map((item, itemIndex) =>
                itemIndex === index ? { ...item, swapAllowed: event.target.checked } : item) } : current)} />{translate("events.allowRoleSwaps")}</label>
          </div>)}
          <div className="worship-section-heading"><strong>{translate("events.planItems")}</strong><ServicePlanTimingBoundary items={planDraft.items} onChange={(items) => setPlanDraft((current) => current ? { ...current, items } : current)} /><button className="button button-secondary" type="button" onClick={() => setPlanDraft((current) => current ? { ...current, items: normalizeServicePlanTiming(current.items, [...current.items, { title: "" }]) } : current)}><Plus size={14} />{translate("events.addPlanItem")}</button>
            <button className="button button-secondary" type="button" disabled={planDraft.items.length >= 100}
              onClick={() => setPlanDraft(current => current ? { ...current,
                items: normalizeServicePlanTiming(current.items, [...current.items, { title: "", isSectionHeading: true }]),
              } : current)}><Plus size={14} />{translate("events.addHeading")}</button></div>
          <ArrangementRepair plan={planDraft.items} songs={songs} disabled={busy}
            onApply={items => setPlanDraft(current => current && { ...current, items })} />
          <SongTimingReview plan={planDraft.items} songs={songs} disabled={busy}
            onExtend={(index, durationMinutes) => updatePlanItem(index, { durationMinutes })} />
          {planDraft.items.map((item, index) => {
            const selectedSong = songs.find((song) => song.id === item.songId);
            return <div className="worship-plan-item" key={index} {...runSheetOrdering.row(index)}><div className="worship-plan-item-heading"><strong>{translate(item.isSectionHeading ? "events.headingTitle" : "events.planItems")} {index + 1}</strong><div><RunSheetRowActions index={index} item={item} ordering={runSheetOrdering} /><button className="community-row-action" type="button" aria-label={`${translate("events.planItems")} ${translate("events.add")}`} disabled={index === 0} onClick={() => movePlanItem(index, index - 1)}><ArrowUp size={14} /></button><button className="community-row-action" type="button" aria-label={`${translate("events.planItems")} ${translate("events.add")}`} disabled={index === planDraft.items.length - 1} onClick={() => movePlanItem(index, index + 1)}><ArrowDown size={14} /></button><button className="community-row-action community-row-delete" type="button" aria-label={translate("events.remove")} disabled={item.songRestricted} onClick={() => removePlanItem(index)}><Trash2 size={14} /></button></div></div>
              {item.isSectionHeading
                ? <ServicePlanHeadingEditor item={item} duration={planHeadingDurations.get(index) ?? 0} onChange={patch => updatePlanItem(index, patch)} />
                : <><label>Section (optional)<input maxLength={80} value={item.section ?? ""} onChange={(event) => updatePlanItem(index, { section: event.target.value })} /></label>
              <div className="form-row"><PlanSongPicker id={"template-song-" + index} item={item} songs={songs} onChoose={(song, version, keep) => updatePlanItem(index, servicePlanSongPatch(item, song, version, selectedSong, keep))} />{selectedSong && <PlanArrangementPicker item={item} song={selectedSong} onChange={patch => updatePlanItem(index, patch)} />}</div>
              <div className="form-row"><label>{translate("events.planItems")}<input required maxLength={160} readOnly={item.songRestricted} value={item.title} onChange={(event) => updatePlanItem(index, { title: event.target.value })} /></label><label>{translate("events.startTime")}<input type="time" value={item.startTime ?? ""} onChange={(event) => updatePlanItem(index, { startTime: event.target.value || undefined })} /></label><label>{translate("events.minutes")}<input type="number" min={item.songId || item.songRestricted ? 0 : 1} max="1440" value={item.durationMinutes ?? ""} onChange={(event) => updatePlanItem(index, { durationMinutes: event.target.value ? Number(event.target.value) : undefined })} /></label></div>
              <UseArrangementDuration item={item} songs={songs} onUse={durationMinutes => updatePlanItem(index, { durationMinutes })} />
              <label>{translate("events.itemNotes")}<input maxLength={500} readOnly={item.songRestricted} value={item.notes ?? ""} onChange={(event) => updatePlanItem(index, { notes: event.target.value })} /></label><ServicePlanResponsibilityEditor item={item} contacts={contacts} roles={planDraft.positions} onChange={(patch) => updatePlanItem(index, patch)} /></>}
            </div>;
          })}
          <div className="form-actions">{planDraft.id && <button className="button button-danger" type="button" disabled={busy} onClick={() => { const current = plans.find((plan) => plan.id === planDraft.id); if (current) void archivePlan(current); }}><Trash2 size={14} />{translate("events.archiveTemplate")}</button>}<button className="button button-secondary" type="button" onClick={() => setPlanDraft(null)}>{translate("events.cancel")}</button><button className="button button-primary" type="submit" disabled={busy}>{translate("events.saveTemplate")}</button></div>
        </form> : <div className="worship-list">{plans.map((plan) => <article className="worship-list-item" key={plan.id}><div className="worship-list-icon"><Music2 size={18} /></div><div className="worship-list-info"><strong>{plan.name}</strong>{plan.description && <small>{plan.description}</small>}
          {plan.calendarId && <small>{translate("events.templateCalendar")} · {planCalendars.calendars.find(calendar => calendar.id === plan.calendarId)?.name
            ?? translate("events.templateCalendarUnavailable")}</small>}
          {plan.sermonSeries && <small>{translate("events.templateSermonSeries")} · {plan.sermonSeries}</small>}
          <small>{plan.positions.map((position) => position.name).join(" · ")}</small><small>{plan.items.map((item) => item.title).join(" → ")}</small></div>{canManage && plan.items.length > 0 && <button className="button button-secondary" type="button" onClick={() => { if (!openServicePlanPrint({ title: plan.name, context: plan.description, plan: plan.items, songs, responsiblesForItem: (item) => servicePlanContactNames(item, contacts) })) onNotice("Allow pop-ups to print the service plan template."); }}>Print template</button>}{canManage && <button className="button button-secondary" type="button" onClick={() => editPlan(plan)}>{translate("events.editTemplate")}</button>}</article>)}{plans.length === 0 && <p className="community-empty">{translate("events.noTemplates")}</p>}</div>}
      </div>}
      <div className="form-actions worship-footer"><button className="button button-secondary" type="button" onClick={onClose}>{translate("events.close")}</button></div>
    </section>
  </div>;
}
