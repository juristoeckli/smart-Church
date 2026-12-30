import { useEffect, useMemo, useRef, useState } from "react";
import { Clock3, X } from "lucide-react";
import { songReviewLabels, planSongFields, planArrangement, rehearsalLinks, rehearsalSeconds, missingDurationLabels, servicePlanSongDetails } from "./service-plan-song-details";
import type { Contact, ServiceEvent, ServicePosition, WorshipSong, LiveRunSheetStatus } from "@smart-church/contracts";
import { staffingPlaceholder } from "./StaffingPerson";
import { CueRoleAssignments, cueTeamLines } from "./ServicePlanPeople";
import { visiblePlanTitle, personalPlanMatcher, personalRoleKeys, roleKey, effectiveServicePlanRoles, servicePlanPeople, servicePlanResponsibilityText, servicePlanRoleAssignees } from "./service-plan-responsibility-ui";
import { PersonalDutyExports } from "./PersonalDutyExports";
import { LiveRunSheetSession } from "./LiveRunSheetSession";
import { liveSegments } from "@smart-church/contracts";
import { formatArrangementDuration, rehearsalTiming } from "./WorshipArrangementDuration";
import { cueDate, missingSlotLabels, songsWithoutScheduledMinutes, songTimingWarnings, nextTeamCue, scheduledTeamCue, runSheetSections, scheduledRunSheetProgress, scheduledSongGroups, timedRunSheet, untimedRunSheetItems } from "./live-run-sheet-schedule";
import { dutyResponse, overlapTimeLabel } from "./staffing-directory";
import { serviceLabels } from "./service-labels";
import { useLiveTeamNotes } from "./use-live-team-notes";
import { AgendaTeamPicker, AgendaTeamPreference, unavailableTeam } from "./AgendaTeamPreference";
import { missingNoteTeams, viewLabels, type NoteView } from "./agenda-note-view";
import { getActiveLanguage, translate } from "./i18n";

function RehearsalLinks({ chart, audio }: { chart?: string; audio?: string }) {
  return <>
    {chart && <> · <a href={chart} target="_blank" rel="noreferrer">{translate("events.chartLink")}</a></>}
    {audio && <> · <a href={audio} target="_blank" rel="noreferrer">{translate("events.audioLink")}</a></>}
  </>;
}

function servicePlanDetails(item: NonNullable<ServiceEvent["timePlan"]>[number], event: ServiceEvent, contacts: Contact[], songs: WorshipSong[], teamNotes: ReturnType<typeof useLiveTeamNotes>, openPerson?: (id: string) => void, openSong?: LiveRunSheetProps["openSong"]) {
  if (item.isSectionHeading || item.songRestricted) return null;
  const song = item.songId ? songs.find(candidate => candidate.id === item.songId) : undefined;
  const arrangement = planArrangement(song, item.arrangementUnavailable ? null : item.arrangementId);
  const { chart, audio } = rehearsalLinks(song, arrangement);
  const notes = teamNotes.forItem(item.agendaItemId);
  const roles = effectiveServicePlanRoles(item);
  const people = servicePlanPeople(item, event.positions ?? [], contacts);
  const text = servicePlanResponsibilityText(item, role => servicePlanRoleAssignees({ title: item.title, position: role }, event.positions ?? [], contacts).map(name => staffingPlaceholder(name) ?? name), event.positions);
  return notes.length || roles.length || people.length || text || song || item.notes?.trim() ? <small>
    {song && <span style={{ display: "block" }}>
      {openSong ? <button type="button" className="staffing-person-link" data-no-translate
        onClick={() => openSong(song.id, item.arrangementUnavailable ? null : arrangement?.id ?? item.arrangementId, item)}>{servicePlanSongDetails(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage())}</button>
        : <span data-no-translate>{servicePlanSongDetails(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage())}</span>}
      <RehearsalLinks chart={chart} audio={audio} />
    </span>}
    <CueRoleAssignments item={item} positions={event.positions ?? []} contacts={contacts} openPerson={openPerson} />

    {text && <> · {text}</>}
    {item.notes?.trim() && <span data-no-translate style={{ display: "block", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.notes}</span>}
    {notes.map((note, index) => <span key={index} data-no-translate style={{ display: "block", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      <strong>{note.category}</strong> · {note.note}
    </span>)}
  </small> : null;
}

function localMinutesFromEventDate(clock: Intl.DateTimeFormat, date: Date, eventDate: string) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, value]));
  const local = Date.parse(parts.year + "-" + parts.month + "-" + parts.day + "T00:00:00Z");
  const serviceDay = Date.parse(eventDate + "T00:00:00Z");
  return (local - serviceDay) / 60_000 + Number(parts.hour) * 60 + Number(parts.minute);
}

function cueDuration(item: NonNullable<ServiceEvent["timePlan"]>[number], slot?: ReturnType<typeof timedRunSheet>[number]) {
  if (!slot || slot.item === item) return item.durationMinutes;
  return { en: "Shared slot", de: "Gemeinsamer Zeitblock", fr: "Créneau partagé", it: "Tempo condiviso" }[getActiveLanguage()];
}

function scheduledLabel(entry: ReturnType<typeof timedRunSheet>[number]) {
  if (!entry.derived) {
    const day = Math.floor(entry.start / 1440);
    return (day ? (day > 0 ? "+" : "") + day + "d " : "") + (entry.item.startTime ?? "");
  }
  const offset = entry.relativeMinutes ?? 0;
  const signed = offset < 0 ? `−${Math.abs(offset)}` : `+${offset}`;
  const day = entry.dayOffset ? `${entry.dayOffset > 0 ? "+" : ""}${entry.dayOffset}d ` : "";
  return `${signed} min · ${day}${entry.scheduledTime ?? ""}`;
}

type LiveRunSheetProps = {
  noteView: NoteView;
  songs?: WorshipSong[];
  openPerson?: (id: string) => void;
  openSong?: (id: string, arrangementId: string | null | undefined, item: NonNullable<ServiceEvent["timePlan"]>[number]) => void;
  event: ServiceEvent; contacts: Contact[]; timeZone: string; departmentId: string; csrfToken: string; canManage: boolean;
};

function slotMap(rows: ReturnType<typeof timedRunSheet>, groups: ReturnType<typeof scheduledSongGroups>) {
  const schedule = new Map(rows.map(row => [row.item, row]));
  for (const [anchor, included] of groups) {
    const slot = schedule.get(anchor);
    if (slot) for (const song of included) schedule.set(song, slot);
  }
  return schedule;
}

export function PersonalRunSheets({ contacts = [], openPerson, events, formatDate, onOpen, onCue, timeZone, matchesPosition, pendingOnly, confirmedOnly, assignedOnly, catalog, openSong }: {
  contacts?: Contact[];
  openPerson?: (id: string) => void;
  catalog?: ReadonlyMap<string, WorshipSong>;
  openSong?: (eventId: string, songId: string, version: string | null | undefined, trigger: HTMLButtonElement) => void;
  matchesPosition?: (position: ServicePosition) => boolean;
  pendingOnly?: boolean;
  confirmedOnly?: boolean;
  assignedOnly?: boolean;
  events: readonly ServiceEvent[];
  formatDate: (date: string) => string;
  onOpen: (event: ServiceEvent) => void;
  onCue?: (event: ServiceEvent, index: number, trigger: HTMLButtonElement) => void;
  timeZone: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [title, untimed] = {
    en: ["My run-sheet assignments", "No fixed time"],
    de: ["Meine Einsätze im Ablaufplan", "Ohne feste Uhrzeit"],
    fr: ["Mes interventions au programme", "Sans heure fixe"],
    it: ["I miei incarichi in scaletta", "Senza orario fisso"],
  }[getActiveLanguage()];
  const [showTeam, setShowTeam] = useState(false);
  const teamLabel = {
    en: "Show cue team", de: "Team pro Ablaufpunkt anzeigen",
    fr: "Afficher l’équipe de chaque intervention", it: "Mostra la squadra per ogni voce"
  }[getActiveLanguage()];
  const [overlapsOnly, setOverlapsOnly] = useState(false);
  const [cueSearch, setCueSearch] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [scope, setScope] = useState("");
  const [all, direct, empty] = {
    en: ["All my assignments", "Direct assignment", "No matching assignments"],
    de: ["Alle meine Einsätze", "Direkt zugeteilt", "Keine passenden Einsätze"],
    fr: ["Toutes mes interventions", "Affectation directe", "Aucune intervention correspondante"],
    it: ["Tutti i miei incarichi", "Incarico diretto", "Nessun incarico corrispondente"],
  }[getActiveLanguage()];
  const options = new Map<string, { label: string; count: number }>();
  const matches = events.flatMap(event => {
    if (event.cancelledAt || !event.timePlan?.length) return [];
    const positions = (event.positions ?? []).filter(position =>
      (!matchesPosition || matchesPosition(position)) &&
      (!pendingOnly || dutyResponse(position) === "pending"));
    const viewer = pendingOnly || confirmedOnly || assignedOnly ? undefined : event.viewerAgendaContactId;
    const matchesItem = personalPlanMatcher(positions, viewer);
    const items = event.timePlan.flatMap((item, index) => matchesItem(item) ? [{ item, index }] : []);
    return items.length ? [{ event, items, positions, viewer }] : [];
  }).sort((a, b) => a.event.eventDate.localeCompare(b.event.eventDate) ||
    (a.event.startTime ?? "").localeCompare(b.event.startTime ?? ""));
  if (!matches.length) return null;
  const labelService = serviceLabels(matches.map(match => match.event), true);
  const available = expanded ? matches.flatMap(({ event, items, positions, viewer }) => {
    const plan = event.timePlan ?? [];
    const times = slotMap(timedRunSheet(event), scheduledSongGroups(plan));
    const sections = runSheetSections(plan);
    const date = formatDate(event.eventDate);
    const name = labelService(event);
    const mine = personalRoleKeys(positions);
    const rows = items.flatMap(({ item, index }) => {
      const labels = new Map<string, string>();
      if (viewer && item.responsibleContactIds?.includes(viewer)) labels.set("direct", direct);
      for (const role of effectiveServicePlanRoles(item)) {
        if (mine.has(roleKey(role))) labels.set("role:" + roleKey(role), role);
      }
      for (const [key, label] of labels) {
        const option = options.get(key) ?? { label, count: 0 };
        option.count++;
        options.set(key, option);
      }
      if (scope && !labels.has(scope)) return [];
      const slot = times.get(item);
      const startDate = cueDate(event.eventDate, slot ? Math.floor(slot.start / 1440) : 0);
      const song = item.songId ? catalog?.get(item.songId) : undefined;
      const version = item.arrangementUnavailable ? null : item.arrangementId;
      const arrangement = planArrangement(song, version);
      const songDetails = song && servicePlanSongDetails(song, arrangement, version, getActiveLanguage());
      return {
        notes: item.notes?.trim(), song, songDetails, links: rehearsalLinks(song, arrangement), version: arrangement?.id ?? version,
        slot, index, startDate, date: formatDate(startDate), event: name, time: slot ? scheduledLabel(slot) : untimed, duration: cueDuration(item, slot),
        title: [sections.get(item), item.title].filter(Boolean).join(" · "),
        roles: scope ? labels.get(scope)! : [...labels.values()].join(", "),
      };
    });
    return rows.length ? [{ event, date, name, rows }] : [];
  }) : [];
  // Compare local service dates on one minute axis, including cues after midnight.
  const intervals = available.flatMap(group => {
    const midnight = Date.parse(group.event.eventDate + "T00:00:00Z") / 60000;
    return group.rows.flatMap(row => row.slot && row.slot.end > row.slot.start
      ? [{ row, group, start: midnight + row.slot.start, end: midnight + row.slot.end }] : []);
  }).sort((a, b) => a.start - b.start);
  type Interval = typeof intervals[number];
  const overlaps = new Map<Interval["row"], { other: Interval; windowLabel: string }[]>();
  function recordOverlap(source: Interval, target: Interval) {
    const list = overlaps.get(source.row) ?? [];
    const date = new Date(Math.max(source.start, target.start) * 60000).toISOString().slice(0, 10);
    const windowLabel = formatDate(date) + " · " + overlapTimeLabel(source.start, source.end, target.start, target.end);
    list.push({ other: target, windowLabel });
    overlaps.set(source.row, list);
  }
  let active: Interval[] = [];
  for (const current of intervals) {
    active = active.filter(prior => prior.end > current.start);
    for (const prior of active) {
      if (current.group.event.id === prior.group.event.id) continue;
      recordOverlap(current, prior);
      recordOverlap(prior, current);
    }
    active.push(current);
  }
  const [onlyLabel, overlapLabel] = {
    en: ["Overlapping cues only", "Overlaps with"],
    de: ["Nur zeitgleiche Einsätze", "Überschneidung mit"],
    fr: ["Interventions simultanées uniquement", "Chevauchement avec"],
    it: ["Solo incarichi sovrapposti", "Si sovrappone a"]
  }[getActiveLanguage()];
  const conflictLabel = { en: "Overlap", de: "Überschneidung", fr: "Chevauchement", it: "Sovrapposizione" }[getActiveLanguage()];
  function exportCueTitle(row: Interval["row"]) {
    const windows = new Set(overlaps.get(row)?.map(entry => entry.windowLabel));
    return [row.title, row.songDetails, ...Array.from(windows, time => conflictLabel + " · " + time)].filter(Boolean).join("\n");
  }
  const selected = serviceId ? available.filter(group => group.event.id === serviceId) : available;
  const normalize = (text: string) => text.normalize("NFC").toLocaleLowerCase(getActiveLanguage());
  const terms = normalize(cueSearch).split(/\s+/).filter(Boolean);
  const groups = !terms.length && !overlapsOnly ? selected : selected.flatMap(group => {
    const rows = group.rows.filter(row => {
      if (overlapsOnly && !overlaps.has(row)) return false;
      const text = normalize([row.date, row.startDate, group.date, group.event.eventDate, row.event, row.time, row.title, row.roles,
        row.songDetails, row.notes].filter(Boolean).join(" "));
      return terms.every(term => /^#\d+$/.test(term) ? term === "#" + (row.index + 1) : text.includes(term));
    });
    return rows.length ? [{ ...group, rows }] : [];
  });
  const searchLabel = {
    en: "Search my cues", de: "Meine Einsätze durchsuchen", fr: "Rechercher mes interventions", it: "Cerca nei miei incarichi"
  }[getActiveLanguage()];
  const allServices = { en: "All services", de: "Alle Gottesdienste", fr: "Tous les cultes", it: "Tutti i culti" }[getActiveLanguage()];
  return <details className="personal-run-sheets directory-card" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{title} ({matches.reduce((total, group) => total + group.items.length, 0)}) · {timeZone}</summary>
    {expanded && (options.size > 1 || scope) && <label>{translate("events.responsiblePeople")}
      <select value={scope} onChange={e => setScope(e.currentTarget.value)}>
        <option value="">{all}</option>
        {scope && !options.has(scope) && <option value={scope} disabled>{empty}</option>}
        {[...options].map(([key, option]) => <option key={key} value={key} data-no-translate>{option.label} ({option.count})</option>)}
      </select>
    </label>}
    {expanded && (available.length > 1 || serviceId) && <label>{translate("events.gathering")}
      <select className="personal-service-filter" value={serviceId} onChange={e => setServiceId(e.target.value)}>
        <option value="">{allServices}</option>
        {serviceId && !selected.length && <option value={serviceId} disabled>{empty}</option>}
        {available.map(group => <option key={group.event.id} value={group.event.id} data-no-translate>
          {group.date} · {group.name} ({group.rows.length})
        </option>)}
      </select>
    </label>}
    {expanded && (overlaps.size > 0 || overlapsOnly) && <label><input type="checkbox" className="personal-cue-overlaps"
      checked={overlapsOnly} onChange={e => setOverlapsOnly(e.target.checked)} />{onlyLabel}</label>}
    {expanded && <label>{searchLabel}
      <input type="search" className="personal-cue-search" value={cueSearch} onChange={e => setCueSearch(e.target.value)} />
      {terms.length > 0 && <span role="status">{groups.reduce((count, group) => count + group.rows.length, 0)} / {selected.reduce((count, group) => count + group.rows.length, 0)}</span>}
    </label>}
    {expanded && !groups.length && <p role="status">{empty}</p>}
    {groups.length > 0 && <label><input type="checkbox" className="personal-show-team" checked={showTeam}
      onChange={event => setShowTeam(event.target.checked)} />{teamLabel}</label>}
    {groups.length > 0 && <PersonalDutyExports title={title} context={timeZone} schedule={groups.flatMap(group => group.rows.map(row => ({ ...row, time: row.slot?.scheduledTime ?? row.slot?.item.startTime ?? row.time, eventId: group.event.id, title: exportCueTitle(row) })))} />}
    {groups.map(({ event, date, name, rows }) => {
      return <section key={event.id}>
        <button type="button" className="staffing-person-link" onClick={() => onOpen(event)}>
          <span data-no-translate>{[date, name].join(" · ")}</span>
        </button>
        <ul>{rows.map(row => {
          const label = <>{row.time}{row.duration != null && <> · {typeof row.duration === "number" ? row.duration + " min" : row.duration}</>} · <span data-no-translate>{[row.title, row.roles].filter(Boolean).join(" · ")}</span></>;
          return <li key={row.index}>{onCue
            ? <button type="button" className="staffing-person-link" onClick={e => onCue(event, row.index, e.currentTarget)}>#{row.index + 1} · {label}</button>
            : label}
            {overlaps.get(row)?.map(({ other, windowLabel }) => {
              const text = [other.group.date, other.group.name, other.row.time, "#" + (other.row.index + 1), other.row.title].join(" · ");
              return <div className="personal-cue-conflict" key={other.group.event.id + ":" + other.row.index}>
                {overlapLabel} {onCue ? <button type="button" className="staffing-person-link" data-no-translate
                  onClick={e => onCue(other.group.event, other.row.index, e.currentTarget)}>{text}</button>
                  : <span data-no-translate>{text}</span>}
                <div data-no-translate>{windowLabel}</div>
              </div>;
            })}
            {showTeam && event.timePlan?.[row.index] && <CueRoleAssignments item={event.timePlan[row.index]}
              positions={event.positions ?? []} contacts={contacts} openPerson={openPerson} />}
            {row.notes && <div className="personal-cue-notes" data-no-translate style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{row.notes}</div>}
            {row.song && row.songDetails && <div className="event-song-links" data-no-translate>
              {openSong ? <button type="button" className="staffing-person-link"
                onClick={e => openSong(event.id, row.song!.id, row.version, e.currentTarget)}>{row.songDetails}</button> : row.songDetails}
              <RehearsalLinks {...row.links} />
            </div>}
          </li>;
        })}</ul>
      </section>;
    })}
  </details>;
}

export function hasLiveRunSheet(event: ServiceEvent) {
  return !event.cancelledAt && !event.importedFrom && Boolean(event.timePlan?.some(item => !item.isSectionHeading));
}

export function LiveRunSheetShortcut({ event, today, onOpen }: {
  event: ServiceEvent; today: string; onOpen: (event: ServiceEvent) => void;
}) {
  if (event.eventDate !== today || !hasLiveRunSheet(event)) return null;
  const label = translate("events.openLiveRunSheet").replace("{event}", () => event.title);
  return <button className="event-action" type="button" title={label} aria-label={label} onClick={() => onOpen(event)}>
    <Clock3 size={15} aria-hidden="true" />
  </button>;
}

export function LiveRunSheetDialog({ onClose, ...props }: LiveRunSheetProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return <dialog ref={dialog} className="modal live-run-sheet-dialog" aria-labelledby="live-run-sheet-title" onClose={onClose}>
    <div className="modal-heading">
      <div><span className="eyebrow">{translate("events.liveRunSheet")}</span><h2 id="live-run-sheet-title">{props.event.title}</h2></div>
      <button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={() => dialog.current?.close()}>
        <X size={19} aria-hidden="true" />
      </button>
    </div>
    <LiveRunSheet {...props} expanded />
  </dialog>;
}

export function LiveRunSheet({ event, noteView, openPerson, openSong, songs = [], contacts, timeZone, departmentId, csrfToken, canManage, expanded = false }: LiveRunSheetProps & { expanded?: boolean }) {
  const [open, setOpen] = useState(false);
  const [songScope, setSongScope] = useState("");
  const [songReview, setSongReview] = useState("");
  const [showSongs, setShowSongs] = useState(false);
  const [showCues, setShowCues] = useState(false);
  const [showGaps, setShowGaps] = useState(false);
  const visible = expanded || open;
  const teamNotes = useLiveTeamNotes(event, departmentId, visible, noteView.focus);
  const [view, all] = viewLabels[getActiveLanguage()];
  const [now, setNow] = useState(() => new Date());
  const rows = useMemo(() => timedRunSheet(event), [event]);
  const clock = useMemo(() => new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }), [timeZone]);

  useEffect(() => {
    if (!visible) return;
    let timer: number;
    function update() {
      setNow(new Date());
      timer = window.setTimeout(update, 60_000 - Date.now() % 60_000);
    }
    update();
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!event.timePlan?.some(item => !item.isSectionHeading) || event.cancelledAt) return null;
  const minute = localMinutesFromEventDate(clock, now, event.eventDate);
  const { current, next, minutesLeft } = scheduledRunSheetProgress(rows, minute);
  const groups = scheduledSongGroups(event.timePlan);
  const sections = runSheetSections(event.timePlan);
  const untimed = untimedRunSheetItems(event.timePlan, rows);
  const personal = event.timePlan.filter(personalPlanMatcher(event.positions ?? [], event.viewerAgendaContactId));
  const schedule = slotMap(rows, groups);
  const [personalLabel, noTime, nowLabel, nextLabel] = {
    en: ["My scheduled duties", "No fixed time", "Now", "Next for me"],
    de: ["Meine Einsätze im Ablauf", "Ohne feste Uhrzeit", "Jetzt", "Mein nächster Einsatz"],
    fr: ["Mes interventions", "Sans heure fixe", "Maintenant", "Ma prochaine intervention"],
    it: ["I miei interventi", "Senza orario fisso", "Ora", "Il mio prossimo intervento"],
  }[getActiveLanguage()];
  const personalSlots = new Set(personal.map(item => schedule.get(item)));
  const upcoming = rows.find(row => row.start > minute && personalSlots.has(row));
  const untimedLabel = {
    en: "Items without a scheduled time", de: "Punkte ohne feste Uhrzeit",
    fr: "Éléments sans horaire fixe", it: "Elementi senza orario fisso",
  }[getActiveLanguage()];
  function details(item: NonNullable<ServiceEvent["timePlan"]>[number]) {
    const section = sections.get(item);
    return <>
      {section && <small data-no-translate> · {section}</small>}
      {servicePlanDetails(item, event, contacts, songs, teamNotes, openPerson, openSong)}
    </>;
  }
  function includedSongs(entry: typeof current) {
    const songsInItem = entry && groups.get(entry.item);
    return songsInItem && <div>
      <p>{translate("events.liveIncludedSongs")}</p>
      <ul>{songsInItem.map((item, index) => <li key={item.agendaItemId ?? index}>
        <span data-no-translate>{visiblePlanTitle(item)}</span>
        {details(item)}
      </li>)}</ul>
    </div>;
  }
  const exportCue = (item: (typeof personal)[number]) => {
    const slot = schedule.get(item);
    const song = item.songId && songs.find(candidate => candidate.id === item.songId);
    const version = item.arrangementUnavailable ? null : item.arrangementId;
    const roleNames = (role: string) => servicePlanRoleAssignees({ title: item.title, position: role },
      event.positions ?? [], contacts).map(name => staffingPlaceholder(name) ?? name);
    return {
      time: slot ? scheduledLabel(slot) : noTime,
      duration: cueDuration(item, slot),
      title: [sections.get(item), item.title, song && servicePlanSongDetails(song, planArrangement(song, version), version, getActiveLanguage())].filter(Boolean).join("\n"),
      responsibility: [...cueTeamLines(item, event.positions ?? [], contacts),
        servicePlanResponsibilityText(item, roleNames, event.positions)].filter(Boolean).join(" · "),
      notes: item.notes ?? "",
      teamNotes: teamNotes.forItem(item.agendaItemId).map(note => note.category + " · " + note.note),
    };
  };
  const cueLabel = {
    en: "Team cues in service order", de: "Teamhinweise im Ablauf",
    fr: "Consignes par ordre de déroulement", it: "Indicazioni in ordine di servizio",
  }[getActiveLanguage()];
  const gaps = visible && teamNotes.loaded && !teamNotes.missing && teamNotes.choices.length
    ? event.timePlan.filter(item => item.agendaItemId && !item.songRestricted && !item.isSectionHeading &&
      !teamNotes.forItem(item.agendaItemId).length) : [];
  const cues = visible && teamNotes.choices.length ? event.timePlan.filter(item =>
    !item.songRestricted && !item.isSectionHeading && teamNotes.forItem(item.agendaItemId).length > 0) : [];
  const partial = teamNotes.loaded && !teamNotes.missing ? cues.flatMap(item => {
    const missing = missingNoteTeams(teamNotes.choices, teamNotes.active, teamNotes.forItem(item.agendaItemId));
    return missing.length ? [{item, missing}] : [];
  }) : [];
  const [checklistLabel, itemLabel, missingLabel, printChecklist] = {
    en: ["Team note checklist", "Plan item", "Missing notes from", "Print checklist"],
    de: ["Checkliste für Teamnotizen", "Ablaufpunkt", "Fehlende Notizen von", "Checkliste drucken"],
    fr: ["Suivi des notes d’équipe", "Élément", "Notes manquantes de", "Imprimer la liste"],
    it: ["Verifica note di squadra", "Voce", "Note mancanti da", "Stampa elenco"],
  }[getActiveLanguage()];
  const missingByItem = new Map(partial.map(({item, missing}) => [item, missing] as const));
  const allSelected = missingNoteTeams(teamNotes.choices, teamNotes.active, []);
  for (const item of gaps) missingByItem.set(item, allSelected);
  const setListLabel = {
    en: "Set list", de: "Liedliste", fr: "Liste des chants", it: "Elenco dei canti"
  }[getActiveLanguage()];
  const nextSongLabel = {
    en: "Next song block", de: "Nächster Liedblock", fr: "Prochain bloc de chants", it: "Prossimo blocco di canti"
  }[getActiveLanguage()];
  const songCues = visible ? event.timePlan.filter(item => item.songId && !item.songRestricted && !item.isSectionHeading) : [];
  const [reviewSongs, allSongs, missingVersion, noChart, noAudio, noMatches] = {
    en: ["Rehearsal check", "All songs", "No active arrangement", "No chart link", "No audio link", "No matching songs."],
    de: ["Probencheck", "Alle Lieder", "Kein aktives Arrangement", "Kein Notenlink", "Kein Audiolink", "Keine passenden Lieder."],
    fr: ["Vérification pour la répétition", "Tous les chants", "Aucun arrangement actif", "Sans lien de partition", "Sans lien audio", "Aucun chant correspondant."],
    it: ["Controllo prove", "Tutti i canti", "Nessun arrangiamento attivo", "Senza link allo spartito", "Senza link audio", "Nessun canto corrispondente."]
  }[getActiveLanguage()];
  const overrunLabel = {
    en: "Slot overrun", de: "Zeitüberschreitung", fr: "Dépassement du créneau", it: "Durata in eccesso"
  }[getActiveLanguage()];
  const [, keyLabel, tempoLabel, meterLabel] = songReviewLabels[getActiveLanguage()];
  const metadataLabel = {
    en: "Incomplete song details", de: "Unvollständige Liedangaben",
    fr: "Informations musicales incomplètes", it: "Dati musicali incompleti"
  }[getActiveLanguage()];
  const songChecks: Record<string, string> = { metadata: metadataLabel, key: keyLabel, tempo: tempoLabel, meter: meterLabel, overrun: overrunLabel, unscheduled: missingSlotLabels[getActiveLanguage()], version: missingVersion, chart: noChart, audio: noAudio, duration: missingDurationLabels[getActiveLanguage()] };
  const [noneWritten, partlyWritten, fullyWritten, missingFor] = {
    en: ["No team notes", "Notes for some teams", "Notes for every team", "Missing notes for"],
    de: ["Keine Teamnotizen", "Notizen für einige Teams", "Notizen für alle Teams", "Fehlende Notizen für"],
    fr: ["Aucune note d’équipe", "Notes pour certaines équipes", "Notes pour toutes les équipes", "Notes manquantes pour"],
    it: ["Nessuna nota del team", "Note per alcuni team", "Note per tutti i team", "Note mancanti per"]
  }[getActiveLanguage()];
  const checkNotes = teamNotes.loaded && !teamNotes.missing && teamNotes.choices.length > 0;
  if (checkNotes) Object.assign(songChecks, { notesNone: noneWritten, notesPartial: partlyWritten, notesAll: fullyWritten });
  const indexedSongs = showSongs ? event.timePlan.flatMap((item, index) => {
    if (!item.songId || item.songRestricted || item.isSectionHeading) return [];
    const song = songs.find(candidate => candidate.id === item.songId);
    const version = item.arrangementUnavailable ? null : item.arrangementId;
    const arrangement = planArrangement(song, version);
    const links = rehearsalLinks(song, arrangement);
    const available = song?.active && arrangement?.active;
    const gaps = available ? [!links.chart && "chart", !links.audio && "audio", !rehearsalSeconds(arrangement) && "duration"] : ["version"];
    const fields = song && available ? planSongFields(song, arrangement, version) : undefined;
    const missing = fields ? [!fields.key?.trim() && "key", !fields.bpm && "tempo", !fields.meter?.trim() && "meter"]
      .filter((key): key is string => Boolean(key)) : [];
    if (missing.length) gaps.push("metadata", ...missing);
    return [{ item, index, song, arrangement, version, gaps, missing, seconds: available ? rehearsalSeconds(arrangement) : undefined }];
  }) : [];
  const excess = new Map<number, number>();
  const missingMinutes = showSongs ? songsWithoutScheduledMinutes(event.timePlan) : new Set<number>();
  if (indexedSongs.length) {
    const durations = new Map(indexedSongs.map(row => [row.index, row.seconds ?? 0]));
    const warnings = new Map(songTimingWarnings(event.timePlan, durations).map(w => [w.anchor, w.excess]));
    for (const { start, anchor, end } of liveSegments(event.timePlan)) {
      const seconds = warnings.get(anchor);
      if (seconds) for (let i = start; i < end; i++) excess.set(i, seconds);
    }
  }
  const [scopeLabel, mineLabel, unassignedLabel] = {
    en: ["Song assignments", "My songs", "No assigned role or person"],
    de: ["Liedzuordnung", "Meine Lieder", "Ohne zugewiesenen Dienst oder Person"],
    fr: ["Affectations des chants", "Mes chants", "Sans rôle ni personne affectée"],
    it: ["Incarichi dei canti", "I miei canti", "Senza ruolo o persona assegnata"]
  }[getActiveLanguage()];
  const personalItems = new Set(personal);
  const songScopes = new Map([["mine", mineLabel], ["unassigned", unassignedLabel]]);
  const scopedSongs = indexedSongs.filter(({ item }) => {
    const roles = effectiveServicePlanRoles(item);
    for (const role of roles) songScopes.set("role:" + roleKey(role), role);
    if (!songScope) return true;
    if (songScope === "mine") return personalItems.has(item);
    if (songScope === "unassigned") return !roles.length && !item.responsibleContactIds?.length && !item.responsibilityText?.trim();
    return roles.some(role => "role:" + roleKey(role) === songScope);
  });
  const songRows = scopedSongs.map(row => {
    const over = excess.get(row.index);
    const unscheduled = missingMinutes.has(row.index);
    const notes = teamNotes.forItem(row.item.agendaItemId);
    const absentTeams = checkNotes && row.item.agendaItemId
      ? missingNoteTeams(teamNotes.choices, teamNotes.active, notes) : undefined;
    const noteState = absentTeams && (!notes.length ? "notesNone" : absentTeams.length ? "notesPartial" : "notesAll");
    const noteWarning = songReview.startsWith("notes") && absentTeams?.length
      ? missingFor + " · " + absentTeams.map(team => team.label).join(", ") : "";
    const timing = [noteWarning, formatArrangementDuration(row.seconds), ...row.missing.map(key => songChecks[key]),
      over && overrunLabel + " +" + formatArrangementDuration(over), unscheduled && songChecks.unscheduled].filter(Boolean).join(" · ");
    return { ...row, timing, gaps: [...row.gaps, noteState, over && "overrun", unscheduled && "unscheduled"] };
  });
  const reviewedSongs = songReview ? songRows.filter(row => row.gaps.includes(songReview)) : songRows;
  const playingTime = rehearsalTiming(reviewedSongs.map(row => row.seconds));
  function upcomingCue(active: NonNullable<LiveRunSheetStatus["active"]>) {
    const { index, title, agendaItemId } = active;
    if (!event.timePlan) return null;
    const team = teamNotes.active && !teamNotes.missing && cues.length
      ? nextTeamCue(event.timePlan, index, title, agendaItemId, cues) : undefined;
    const own = personal.length ? nextTeamCue(event.timePlan, index, title, agendaItemId, personal) : undefined;
    const music = songCues.length ? nextTeamCue(event.timePlan, index, title, agendaItemId, songCues) : undefined;
    const shown = [{ index: active.nextIndex, title: active.nextTitle, agendaItemId: active.nextAgendaItemId },
      ...(active.nextSongCues ?? [])];
    const alreadyShown = music?.items.every(item => shown.some(cue =>
      cue.index !== undefined && event.timePlan?.[cue.index] === item && cue.title === item.title &&
      (!cue.agendaItemId || cue.agendaItemId === item.agendaItemId)));
    return <>{renderCue(own, undefined, nextLabel)}{renderCue(team)}{!alreadyShown && renderCue(music, undefined, nextSongLabel)}</>;
  }
  function renderCue(cue: ReturnType<typeof nextTeamCue>, minutesUntil?: number, personalTitle?: string) {
    if (!cue) return null;
    const row = rows.find(entry => entry.item === cue.anchor);
    const label = personalTitle ?? { en: "Next team cue", de: "Nächster Teamhinweis", fr: "Prochaine consigne", it: "Prossima indicazione" }[getActiveLanguage()];
    return <section aria-label={label}>
      <p>{label}{row && scheduledLabel(row) && " · " + scheduledLabel(row)}
        {minutesUntil !== undefined && minutesUntil <= 1440 && " · " + new Intl.RelativeTimeFormat(getActiveLanguage(), { style: "short" }).format(minutesUntil, "minute")}
      </p>
      <ul>{cue.items.map((item, index) => <li key={item.agendaItemId ?? index}>
        <strong data-no-translate>{visiblePlanTitle(item)}</strong>{details(item)}
      </li>)}</ul>
    </section>;
  }
  const scheduledCue = teamNotes.active && !teamNotes.missing
    ? scheduledTeamCue(event.timePlan, rows, minute, cues) : undefined;
  const scheduledMusic = songCues.length ? scheduledTeamCue(event.timePlan, rows, minute, songCues) : undefined;
  const session = visible && <>
    {teamNotes.choices.length > 0 && <label>{view}<select value={teamNotes.active} onChange={e => noteView.setFocus(e.target.value)}>
      {teamNotes.missing && <option value={teamNotes.active} disabled>{unavailableTeam()}</option>}
      {!teamNotes.missing && teamNotes.active.startsWith("teams:") && <option value={teamNotes.active} data-no-translate>{teamNotes.label}</option>}
      <option value="">{all}</option>
      {teamNotes.choices.map(c => <option key={c.id} value={c.id} data-no-translate>{c.label}</option>)}
    </select></label>}
    <AgendaTeamPicker view={noteView} choices={teamNotes.choices} />
    {teamNotes.choices.length > 0 && <AgendaTeamPreference view={noteView} missing={teamNotes.missing} />}
    {teamNotes.loaded && teamNotes.missing && !teamNotes.choices.length && <p role="status">{unavailableTeam()}</p>}
    {teamNotes.refresh && <div className="button-row">
      {teamNotes.unavailable && <span role="status">{{
        en: "Could not load run-sheet notes.", de: "Ablaufnotizen konnten nicht geladen werden.",
        fr: "Impossible de charger les notes du déroulement.", it: "Impossibile caricare le note della scaletta.",
      }[getActiveLanguage()]}</span>}
      <button type="button" className="button button-quiet" disabled={teamNotes.refreshing}
        aria-busy={teamNotes.refreshing} onClick={teamNotes.refresh}>{{
          en: "Refresh team notes", de: "Teamnotizen aktualisieren",
          fr: "Actualiser les notes des équipes", it: "Aggiorna le note dei team",
        }[getActiveLanguage()]}</button>
    </div>}
    {personal.length > 0 && <details className="personal-run-sheet">
      <summary>{personalLabel} ({personal.length}){upcoming && " · " + scheduledLabel(upcoming)}</summary>
      <PersonalDutyExports key={teamNotes.active} title={event.title + " · " + personalLabel}
        context={[event.eventDate, timeZone, event.location, event.room].filter(Boolean).join(" · ")}
        team={teamNotes.label} rows={personal.map(exportCue)} />
      <ol>{personal.map((item, index) => {
        const slot = schedule.get(item);
        return <li key={item.agendaItemId ?? index}>
          {slot && slot === current && <strong>{nowLabel} · </strong>}
          {slot && slot === upcoming && <strong>{nextLabel} · </strong>}
          {slot ? scheduledLabel(slot) : noTime} · <strong data-no-translate>{visiblePlanTitle(item)}</strong>{details(item)}
        </li>;
      })}</ol>
    </details>}
    <LiveRunSheetSession renderNextCue={upcomingCue} eventId={event.id} departmentId={departmentId} csrfToken={csrfToken}
    renderItemDetails={(index, title, agendaItemId) => {
      const item = event.timePlan?.[index];
      return item && item.title === title && (!agendaItemId || item.agendaItemId === agendaItemId) ? details(item) : null;
    }}
    canManage={canManage && hasLiveRunSheet(event)}>
    {(!untimed.length || current || next) && <>
    <p>Scheduled times · {timeZone}</p>
    <p role="status">{current ? <>Current item{scheduledLabel(current) && ` · ${scheduledLabel(current)}`} · <strong>{visiblePlanTitle(current.item)}</strong>{details(current.item)}</> : "No timed item is scheduled now."}</p>
    {includedSongs(current)}
    {current && <p>{minutesLeft} {minutesLeft === 1 ? "minute" : "minutes"} remaining</p>}
    {next ? <p>Next · {scheduledLabel(next)} · <strong>{visiblePlanTitle(next.item)}</strong>{details(next.item)}</p> : <p>No later timed item.</p>}
    {includedSongs(next)}
    {renderCue(scheduledCue, scheduledCue?.minutesUntil)}
    {scheduledMusic && scheduledMusic.anchor !== next?.item && renderCue(scheduledMusic, scheduledMusic.minutesUntil, nextSongLabel)}
    </>}
    {untimed.length > 0 && <section aria-label={untimedLabel}>
      <p>{untimedLabel}</p>
      <ol>{untimed.map((item, index) => <li key={item.agendaItemId ?? index}>
        <strong data-no-translate>{visiblePlanTitle(item)}</strong>{details(item)}
      </li>)}</ol>
    </section>}
  </LiveRunSheetSession>
    {songCues.length > 0 && <details className="live-set-list" open={showSongs} onToggle={e => setShowSongs(e.currentTarget.open)}>
      <summary>{setListLabel} ({songCues.length})</summary>
      {showSongs && <>
        <label>{reviewSongs}
          <select value={songReview} onChange={e => setSongReview(e.target.value)}>
            <option value="">{allSongs} ({songRows.length})</option>
            {songReview.startsWith("notes") && !checkNotes && <option disabled value={songReview}>{unavailableTeam()}</option>}
            {Object.entries(songChecks).map(([key, label]) =>
              <option key={key} value={key}>{label} ({songRows.filter(row => row.gaps.includes(key)).length})</option>)}
          </select>
        </label>
        <label>{scopeLabel}
          <select className="set-list-scope" value={songScope} onChange={e => setSongScope(e.target.value)}>
            <option value="">{allSongs}</option>
            {songScope && !songScopes.has(songScope) && <option value={songScope} disabled>{noMatches}</option>}
            {[...songScopes].map(([key, label]) => <option key={key} value={key} data-no-translate>{label}</option>)}
          </select>
        </label>
        {reviewedSongs.length > 0 && <p role="status">{playingTime}</p>}
        {!reviewedSongs.length ? <p role="status">{noMatches}</p> : <PersonalDutyExports setList key={JSON.stringify([teamNotes.active, songReview, songScope])}
          title={[event.title, setListLabel, songScopes.get(songScope), songChecks[songReview]].filter(Boolean).join(" · ")}
          context={[event.eventDate, timeZone, event.location, event.room, playingTime].filter(Boolean).join(" · ")}
          team={teamNotes.label} rows={reviewedSongs.map(({item, song, version, arrangement, timing}) => {
            const slot = schedule.get(item);
            return {
              time: slot ? scheduledLabel(slot) : noTime, duration: cueDuration(item, slot),
              title: [sections.get(item), item.title, song && servicePlanSongDetails(song, arrangement, version, getActiveLanguage()), timing].filter(Boolean).join("\n"),
              responsibility: "", notes: "",
              teamNotes: teamNotes.forItem(item.agendaItemId).map(note => note.category + " · " + note.note),
            };
          })} />}
        <ol>{reviewedSongs.map(({item, timing}, index) => {
          const slot = schedule.get(item);
          return <li key={item.agendaItemId ?? index}>
            {slot ? scheduledLabel(slot) : noTime} · <strong data-no-translate>{visiblePlanTitle(item)}</strong>{timing && <small> · {timing}</small>}{details(item)}
          </li>;
        })}</ol>
      </>}
    </details>}
    {teamNotes.choices.length > 0 && <details className="live-team-cues" open={showCues} onToggle={event => setShowCues(event.currentTarget.open)}>
      <summary>{cueLabel} ({cues.length})</summary>
      {showCues && cues.length > 0 && teamNotes.loaded && !teamNotes.missing && <PersonalDutyExports
        key={JSON.stringify([event.id, teamNotes.active])} title={event.title + " · " + cueLabel}
        context={[event.eventDate, timeZone, event.location, event.room].filter(Boolean).join(" · ")}
        printAction={{ en: "Print team cues", de: "Teamhinweise drucken", fr: "Imprimer les consignes", it: "Stampa indicazioni" }[getActiveLanguage()]}
        team={teamNotes.label} rows={cues.map(exportCue)} />}
      {showCues && (cues.length === 0 ? <p>{viewLabels[getActiveLanguage()][3]}</p> : <ol>
        {cues.map(item => {
          const row = rows.find(entry => entry.item === item);
          return <li key={item.agendaItemId}>
            {row && scheduledLabel(row) && <span>{scheduledLabel(row)} · </span>}
            <strong data-no-translate>{visiblePlanTitle(item)}</strong>{details(item)}
          </li>;
        })}
      </ol>)}
    </details>}
    {missingByItem.size > 0 && <details className="live-note-checklist">
      <summary>{checklistLabel} ({missingByItem.size})</summary>
      <PersonalDutyExports title={event.title + " · " + checklistLabel} printAction={printChecklist}
        context={[event.eventDate, timeZone, event.location, event.room].filter(Boolean).join(" · ")}
        roster={{ headings: [translate("events.time"), itemLabel, missingLabel],
          rows: event.timePlan.flatMap(item => {
            const missing = missingByItem.get(item);
            if (!missing) return [];
            const slot = schedule.get(item);
            return [[slot ? scheduledLabel(slot) : noTime, [sections.get(item), visiblePlanTitle(item)].filter(Boolean).join(" · "),
              missing.map(team => team.label).join(", ")]];
          }) }} />
    </details>}
    {partial.length > 0 && <details className="live-partial-notes">
      <summary>{{ en: "Some teams missing notes", de: "Notizen einzelner Teams fehlen",
        fr: "Notes manquantes pour certaines équipes", it: "Note mancanti per alcune squadre" }[getActiveLanguage()]} ({partial.length})</summary>
      <ol>{partial.map(({item, missing}) => {
        const row = schedule.get(item);
        return <li key={item.agendaItemId}>
          {row && scheduledLabel(row) && <span>{scheduledLabel(row)} · </span>}
          <strong data-no-translate>{visiblePlanTitle(item)}</strong> · <bdi data-no-translate>{missing.map(team => team.label).join(", ")}</bdi>
        </li>;
      })}</ol>
    </details>}
    {gaps.length > 0 && <details className="live-note-gaps" open={showGaps} onToggle={event => {
      if (event.target === event.currentTarget) setShowGaps(event.currentTarget.open);
    }}>
      <summary>{{ en: "Items without visible team notes", de: "Punkte ohne sichtbare Teamnotizen",
        fr: "Éléments sans notes d’équipe visibles", it: "Voci senza note di squadra visibili" }[getActiveLanguage()]} ({gaps.length})</summary>
      {showGaps && <ol>{gaps.map(item => {
        const row = schedule.get(item);
        return <li key={item.agendaItemId}>
          {row && scheduledLabel(row) && <span>{scheduledLabel(row)} · </span>}
          <strong data-no-translate>{visiblePlanTitle(item)}</strong>{details(item)}
        </li>;
      })}</ol>}
    </details>}
  </>;
  if (expanded) return session;
  return <details onToggle={(change) => setOpen(change.currentTarget.open)}>
    <summary>{translate("events.liveRunSheet")}</summary>
    {session}
  </details>;
}
