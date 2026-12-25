import { useRehearsalFilters } from "./useRehearsalFilters";
import { songSegmentOverruns, songsWithoutScheduledMinutes, missingSlotLabels } from "./live-run-sheet-schedule";
import { formatArrangementDuration } from "./WorshipArrangementDuration";
import { pendingStaffIndexes } from "./ServiceStaffEmail";
import { AgendaTeamPicker, AgendaTeamPreference, unavailableTeam } from "./AgendaTeamPreference";
import { missingNoteTeams, teamIds, type NoteView } from "./agenda-note-view";
import { useLiveTeamNotes } from "./use-live-team-notes";
import { useState } from "react";
import { csvCell, printHtml } from "./service-exports";
import { ServicePlanPeople } from "./ServicePlanPeople";
import { effectiveServicePlanRoles, personalPlanMatcher, roleKey, servicePlanPeople } from "./service-plan-responsibility-ui";
import { RehearsalMaterials } from "./EventSongSequence";
import { scheduleServicePlan, type Contact, type ServiceEvent, type WorshipSong } from "@smart-church/contracts";
import { matchesTeamStaffing } from "./staffing-directory";
import { getActiveLanguage, translate } from "./i18n";
import { rehearsalLinks, missingDurationLabels, rehearsalSeconds, planArrangement, planSongFields, servicePlanSongDetails } from "./service-plan-song-details";

function RehearsalTeamNotes({ event, departmentId, cues, openCue, noteView }: {
  noteView?: NoteView;
  event: ServiceEvent; departmentId: string;
  cues: { index: number; label: string; songId: string }[];
  openCue: (event: ServiceEvent, index: number, songId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [localFocus, setLocalFocus] = useState("");
  const view = noteView ?? { focus: localFocus, setFocus: setLocalFocus };
  const { focus, setFocus } = view;
  const multiple = teamIds(focus).length > 1;
  const notes = useLiveTeamNotes(event, departmentId, expanded, focus);
  const [heading, choose, empty, retry] = {
    en: ["Song team notes", "Choose a team", "No matching notes.", "Reload team notes"],
    de: ["Teamnotizen zu Liedern", "Team wählen", "Keine passenden Notizen.", "Teamnotizen neu laden"],
    fr: ["Notes d’équipe des chants", "Choisir une équipe", "Aucune note correspondante.", "Recharger les notes"],
    it: ["Note della squadra per i canti", "Scegli una squadra", "Nessuna nota corrispondente.", "Ricarica le note"],
  }[getActiveLanguage()];
  const [mode, setMode] = useState<"written" | "missing" | "partial">("written");
  const current = !multiple && mode === "partial" ? "written" : mode;
  const partialLabel = { en: "Some teams missing notes", de: "Notizen einzelner Teams fehlen",
    fr: "Notes manquantes pour certaines équipes", it: "Note mancanti per alcune squadre" }[getActiveLanguage()];
  const [withNotes, withoutNotes] = {
    en: ["With team notes", "Without team notes"],
    de: ["Mit Teamnotizen", "Ohne Teamnotizen"],
    fr: ["Avec notes d’équipe", "Sans notes d’équipe"],
    it: ["Con note della squadra", "Senza note della squadra"],
  }[getActiveLanguage()];
  const checked = notes.loaded && focus && !notes.missing ? cues.flatMap(cue => {
    const id = event.timePlan?.[cue.index]?.agendaItemId;
    if (!id) return [];
    const entries = notes.forItem(id);
    const missing = missingNoteTeams(notes.choices, focus, entries);
    return [{ cue, entries, missing }];
  }) : [];
  const written = checked.filter(item => item.entries.length > 0);
  const partial = written.filter(item => item.missing.length > 0);
  const annotated = current === "missing" ? checked.filter(item => !item.entries.length)
    : current === "partial" ? partial : written;
  return <details className="rehearsal-team-notes" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{heading}</summary>
    {notes.unavailable && <button type="button" disabled={notes.refreshing} onClick={notes.refresh}>{retry}</button>}
    {notes.loaded && notes.choices.length > 0 && <select aria-label={choose} value={notes.missing ? "" : focus}
      onChange={e => setFocus(e.currentTarget.value)}>
      <option value="" disabled>{choose}</option>
      {multiple && !notes.missing && <option value={focus} data-no-translate>{notes.label}</option>}
      {notes.choices.map(team => <option key={team.id} value={team.id} data-no-translate>{team.label}</option>)}
    </select>}
    {notes.loaded && focus && <>
      {notes.missing && <p role="status">{unavailableTeam()}</p>}
      <AgendaTeamPicker view={view} choices={notes.choices} />
      <AgendaTeamPreference view={view} missing={notes.missing} />
    </>}
    {checked.length > 0 && <div className="form-actions">
      <button type="button" className="button button-secondary" aria-pressed={current === "written"}
        onClick={() => setMode("written")}>{withNotes} ({written.length})</button>
      <button type="button" className="button button-secondary" aria-pressed={current === "missing"}
        onClick={() => setMode("missing")}>{withoutNotes} ({checked.length - written.length})</button>
      {multiple && <button type="button" className="button button-secondary" aria-pressed={current === "partial"}
        onClick={() => setMode("partial")}>{partialLabel} ({partial.length})</button>}
    </div>}
    {notes.loaded && !notes.missing && (!notes.choices.length || (focus && !annotated.length)) && <p role="status">{empty}</p>}
    {annotated.map(({cue, entries, missing}) => <div className="rehearsal-note-cue" key={cue.index}>
      <button type="button" className="button button-quiet" data-no-translate
        onClick={() => openCue(event, cue.index, cue.songId)}>{cue.label}</button>
      {multiple && entries.length > 0 && missing.length > 0 && <small>{withoutNotes} · <bdi data-no-translate>
        {missing.map(team => team.label).join(", ")}</bdi></small>}
      {entries.map((entry, i) => <p key={i} data-no-translate style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{multiple && <strong>{entry.category} · </strong>}{entry.note}</p>)}
    </div>)}
  </details>;
}

function songStaffing(event: ServiceEvent, roles: string[]) {
  const issues: { kind: "missing" | "unfilled" | "declined" | "awaiting"; role: string; index?: number }[] = [];
  for (const role of roles) {
    let found = false;
    event.positions?.forEach((slot, index) => {
      if (roleKey(slot.name) !== roleKey(role)) return;
      found = true;
      for (const kind of ["unfilled", "declined", "awaiting"] as const) {
        if (matchesTeamStaffing(slot, kind)) issues.push({ role, index, kind });
      }
    });
    if (!found) issues.push({ role, kind: "missing" });
  }
  return issues;
}

export function MarkedServiceSongs({ noteView, events, catalog, eventLabel, openEvent, openCue, openSong, departmentId, localFiles, importedFiles, personal, contacts, openPerson, openSlot, onPendingDraft }: {
  noteView?: (event: ServiceEvent) => NoteView;
  onPendingDraft?: (slots: { event: ServiceEvent; index: number }[]) => void;
  openSlot?: (event: ServiceEvent, index: number) => void;
  contacts: Contact[]; openPerson?: (id: string) => void;
  personal?: { matches: (position: NonNullable<ServiceEvent["positions"]>[number]) => boolean; pending: boolean; confirmed?: boolean };
  departmentId: string; localFiles: boolean; importedFiles: boolean;
  events: ServiceEvent[];
  catalog: ReadonlyMap<string, WorshipSong>;
  eventLabel: (event: ServiceEvent) => string;
  openEvent: (event: ServiceEvent) => void;
  openCue: (event: ServiceEvent, index: number, songId: string) => void;
  openSong: (eventId: string, songId: string, arrangementId: string | null | undefined, trigger: HTMLButtonElement) => void;
}) {
  const language = getActiveLanguage();
  const [personId, setPersonId] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [cueRole, setCueRole] = useState("");
  const cueRoles = new Map<string, string>();
  const [serviceId, setServiceId] = useState("");
  const [linkFilter, setLinkFilter] = useState("");
  const [search, setSearch] = useState("");
  const normalize = (value: string) => value.normalize("NFC").toLocaleLowerCase(language);
  const terms = normalize(search).split(/\s+/).filter(Boolean);
  function matchesSearch(song: string, event: ServiceEvent, cue: string) {
    if (!terms.length) return true;
    const details = normalize([song, eventLabel(event), cue].join(" "));
    return terms.every(term => details.includes(term));
  }
  const [musicFilter, setMusicFilter] = useState("");
  const [musicLabel, allMusic, incomplete, missingKey, missingTempo, missingMeter, unavailableVersion] = {
    en: ["Song details", "All arrangements", "Incomplete details", "Missing key", "Missing tempo", "Missing time signature", "Unavailable arrangement"],
    de: ["Lieddetails", "Alle Arrangements", "Unvollständige Angaben", "Tonart fehlt", "Tempo fehlt", "Taktart fehlt", "Arrangement nicht verfügbar"],
    fr: ["Détails du chant", "Tous les arrangements", "Détails incomplets", "Tonalité manquante", "Tempo manquant", "Mesure manquante", "Arrangement indisponible"],
    it: ["Dettagli del canto", "Tutti gli arrangiamenti", "Dati incompleti", "Tonalità mancante", "Tempo mancante", "Metro mancante", "Arrangiamento non disponibile"],
  }[language];
  const [issue, setIssue] = useState("");
  const labels = {
    missing: ({ en: "No matching position", de: "Keine passende Position", fr: "Aucun poste correspondant", it: "Nessuna posizione corrispondente" })[language],
    unfilled: translate("events.unassigned"), declined: translate("events.declined"), awaiting: translate("events.awaitingResponse"),
  };
  const counts = new Map<keyof typeof labels, number>();
  const people = new Map<string, string>();
  const groups = new Map<string, {
    fields: ReturnType<typeof planSongFields>; gaps: string[]; label: string; song: WorshipSong; arrangement?: WorshipSong["arrangements"][number]; unavailable: boolean;
    services: Map<ServiceEvent, { index: number; unscheduled: boolean; overrun: string; label: string; roles: string; roleKeys: string[]; issues: ReturnType<typeof songStaffing>; assigned: ReturnType<typeof servicePlanPeople> }[]>;
  }>();
  for (const event of events) {
    const mine = personal && personalPlanMatcher((event.positions ?? []).filter(personal.matches),
      personal.pending || personal.confirmed ? undefined : event.viewerAgendaContactId);
    const schedule = event.isAllDay ? null : scheduleServicePlan(event.timePlan ?? [], event.startTime);
    const durations = new Map<number, number>();
    event.timePlan?.forEach((item, index) => {
      if (!item.songId || item.songRestricted || item.isSectionHeading || item.arrangementUnavailable) return;
      const seconds = rehearsalSeconds(planArrangement(catalog.get(item.songId), item.arrangementId));
      if (seconds) durations.set(index, seconds);
    });
    const unscheduled = songsWithoutScheduledMinutes(event.timePlan ?? []);
    const excess = songSegmentOverruns(event.timePlan ?? [], durations);
    event.timePlan?.forEach((item, index) => {
      if (mine && !mine(item)) return;
      if (!item.songId || item.songRestricted || item.isSectionHeading) return;
      const song = catalog.get(item.songId);
      if (!song) return;
      const selected = item.arrangementUnavailable ? null : item.arrangementId;
      const arrangement = planArrangement(song, selected);
      const key = JSON.stringify([song.id, arrangement?.id ?? selected, selected === null]);
      let group = groups.get(key);
      if (!group) {
        const fields = planSongFields(song, arrangement, selected, language);
        const gaps = selected === null || (selected && !arrangement?.active) ? ["unavailable"]
          : [!fields.key?.trim() && "key", !fields.bpm && "tempo", !fields.meter?.trim() && "meter",
              !rehearsalSeconds(arrangement) && "duration"].filter((value): value is string => !!value);
        group = {
          fields, gaps,
          label: servicePlanSongDetails(song, arrangement, selected, language),
          song, arrangement,
          unavailable: selected === null || (!!selected && !arrangement), services: new Map(),
        };
        groups.set(key, group);
      }
      const cues = group.services.get(event) ?? [];
      const timing = schedule?.[index];
      const offset = timing?.dayOffset ? (timing.dayOffset > 0 ? "+" : "") + timing.dayOffset + "d " : "";
      const time = timing ? offset + timing.startTime : item.startTime;
      const assigned = servicePlanPeople(item, event.positions ?? [], contacts, cueRole);
      if (!personal && openPerson) for (const person of assigned) {
        if (person.id) people.set(person.id, person.name);
      }
      const roles = effectiveServicePlanRoles(item);
      for (const role of roles) if (!cueRoles.has(roleKey(role))) cueRoles.set(roleKey(role), role);
      const scopedRoles = cueRole ? roles.filter(role => roleKey(role) === cueRole) : roles;
      const issues = openSlot ? songStaffing(event, scopedRoles) : [];
      for (const kind of new Set(issues.map(i => i.kind))) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      cues.push({ index, unscheduled: unscheduled.has(index), overrun: formatArrangementDuration(excess.get(index)) || "", assigned, issues, roleKeys: roles.map(roleKey), roles: scopedRoles.join(", "), label: ["#" + (index + 1), time, item.title].filter(Boolean).join(" · ") });
      group.services.set(event, cues);
    });
  }
  const music = useRehearsalFilters([...groups.values()]);
  if (!groups.size) return null;
  const title = personal ? { en: "My songs", de: "Meine Lieder", fr: "Mes chants", it: "I miei canti" }[language] : {
    en: "Songs by arrangement", de: "Lieder nach Arrangement",
    fr: "Chants par arrangement", it: "Canti per arrangiamento",
  }[language];
  const selected = personId;
  const activeIssue = issue;
  const serviceOptions = new Map<string, ServiceEvent>();
  for (const group of groups.values()) for (const event of group.services.keys()) serviceOptions.set(event.id, event);
  const orderServices = (a: ServiceEvent, b: ServiceEvent) => a.eventDate.localeCompare(b.eventDate)
    || a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id);
  const matching = [...groups].flatMap(([key, group]) => {
    if (!music.matches(group.fields)) return [];
    const services = [...group.services].filter(([event]) => !serviceId || event.id === serviceId).map(([event, cues]) => [event,
      cues.filter(cue => (!cueRole || cue.roleKeys.includes(cueRole)) && (!selected || cue.assigned.some(person => person.id === selected))
        && (!activeIssue || cue.issues.some(i => i.kind === activeIssue))
        && matchesSearch(group.label, event, cue.label))] as const)
      .filter(([, cues]) => cues.length);
    return services.length ? [{ key, group, services }] : [];
  });
  const overrun = { en: "Over scheduled time", de: "Zeitüberschreitung", fr: "Dépassement de durée", it: "Durata superata" }[language];
  const [flagged, clear] = {
    en: ["Any warning", "No warnings"], de: ["Mit Warnungen", "Ohne Warnungen"],
    fr: ["Avec avertissements", "Sans avertissement"], it: ["Con avvisi", "Senza avvisi"],
  }[language];
  const musicOptions = Object.entries({ flagged, clear, incomplete, key: missingKey, tempo: missingTempo, meter: missingMeter, unavailable: unavailableVersion, duration: missingDurationLabels[language], unscheduled: missingSlotLabels[language], overrun });
  const warningText = (gaps: string[]) => musicOptions.filter(([id]) => gaps.includes(id)).map(([, label]) => label).join(", ");
  function matchesMusic(gaps: string[], cue: { overrun: string; unscheduled: boolean }, filter: string) {
    switch (filter) {
      case "overrun": return !!cue.overrun;
      case "unscheduled": return cue.unscheduled;
      case "incomplete": return gaps.length > 0;
      case "flagged": return gaps.length > 0 || !!cue.overrun || cue.unscheduled;
      case "clear": return !gaps.length && !cue.overrun && !cue.unscheduled;
      default: return gaps.includes(filter);
    }
  }
  function filterMusic(filter: string) {
    if (!filter) return matching;
    return matching.flatMap(entry => {
      const services = entry.services.map(([event, cues]) => [event, cues.filter(cue => matchesMusic(entry.group.gaps, cue, filter))] as const)
        .filter(([, cues]) => cues.length);
      return services.length ? [{ ...entry, services }] : [];
    });
  }
  const [linksLabel, anyLinks, bothLinks, noLinks] = {
    en: ["Rehearsal links", "All arrangements", "Chart and audio", "No rehearsal links"],
    de: ["Probenlinks", "Alle Arrangements", "Noten und Audio", "Keine Probenlinks"],
    fr: ["Liens de répétition", "Toutes les versions", "Partition et audio", "Aucun lien de répétition"],
    it: ["Link per le prove", "Tutti gli arrangiamenti", "Partitura e audio", "Nessun link per le prove"],
  }[language];
  const linkOptions = { chart: translate("events.chartLink"), audio: translate("events.audioLink"), both: bothLinks, none: noLinks };
  const arrangements = filterMusic(musicFilter).map(entry => {
    const { song, arrangement, unavailable } = entry.group;
    const { chart, audio } = rehearsalLinks(song, unavailable ? undefined : arrangement);
    const links = { chart: !!chart, audio: !!audio, both: !!chart && !!audio, none: !chart && !audio };
    return { ...entry, links };
  });
  const visible = arrangements.filter(entry => !linkFilter || entry.links[linkFilter as keyof typeof linkOptions]);
  const [exportLabel, ...headings] = {
    en: ["Export rehearsal list (CSV)", "Event", "Cue", "Song", "Arrangement", "Key", "BPM", "Time signature", "Roles", "Missing details"],
    de: ["Probenliste exportieren (CSV)", "Anlass", "Ablaufpunkt", "Lied", "Arrangement", "Tonart", "BPM", "Taktart", "Dienste", "Fehlende Angaben"],
    fr: ["Exporter la liste de répétition (CSV)", "Événement", "Élément", "Chant", "Arrangement", "Tonalité", "BPM", "Mesure", "Rôles", "Détails manquants"],
    it: ["Esporta elenco prove (CSV)", "Evento", "Voce", "Canto", "Arrangiamento", "Tonalità", "BPM", "Metro", "Ruoli", "Dati mancanti"],
  }[language];
  headings.push(translate("events.durationInMinutes"), translate("events.arrangementDuration") + " (m:ss)", overrun + " (m:ss)");
  const [printLabel, popupMessage] = {
    en: ["Print rehearsal list", "Allow pop-ups to print the rehearsal list."],
    de: ["Probenliste drucken", "Erlaube Pop-ups zum Drucken der Probenliste."],
    fr: ["Imprimer la liste de répétition", "Autorisez les fenêtres contextuelles pour imprimer la liste."],
    it: ["Stampa elenco prove", "Consenti le finestre a comparsa per stampare l’elenco."],
  }[language];
  const occurrences = visible.flatMap(({ group, services }) => services.flatMap(([event, cues]) =>
    cues.map(cue => ({ event, cue, group }))));
  occurrences.sort((a, b) => orderServices(a.event, b.event) || a.cue.index - b.cue.index);
  const [allServices, missingService, jump] = {
    en: ["All services", "Service unavailable", "Open cue in run-sheet order"],
    de: ["Alle Anlässe", "Anlass nicht verfügbar", "Ablaufpunkt in Programmreihenfolge öffnen"],
    fr: ["Tous les événements", "Événement indisponible", "Ouvrir dans l’ordre du déroulé"],
    it: ["Tutti gli eventi", "Evento non disponibile", "Apri una voce in ordine di scaletta"],
  }[language];
  const [cueCount, playingTime, unknownTime] = {
    en: ["Song cues", "Known playing time", "Duration unknown"],
    de: ["Liedeinsätze", "Bekannte Spielzeit", "Dauer unbekannt"],
    fr: ["Passages musicaux", "Durée musicale connue", "Durée inconnue"],
    it: ["Brani in scaletta", "Durata musicale nota", "Durata sconosciuta"],
  }[language];
  let seconds = 0;
  let unknown = 0;
  for (const { group } of occurrences) {
    const duration = rehearsalSeconds(group.arrangement);
    if (duration) seconds += duration;
    else unknown++;
  }
  const timing = [
    cueCount + " (" + occurrences.length + ")",
    seconds > 0 && playingTime + " " + formatArrangementDuration(seconds),
    unknown > 0 && unknownTime + " (" + unknown + ")",
  ].filter(Boolean).join(" · ");
  function exportRehearsal(print: boolean) {
    const rows = occurrences.map(({ event, cue, group }) => [
      eventLabel(event), cue.label, group.song.title, group.fields.name ?? "", group.fields.key ?? "",
      group.fields.bpm ?? "", group.fields.meter ?? "", cue.roles,
      warningText(cue.unscheduled ? [...group.gaps, "unscheduled"] : group.gaps), event.timePlan?.[cue.index]?.durationMinutes ?? "",
      formatArrangementDuration(rehearsalSeconds(group.arrangement)), cue.overrun,
    ]);
    if (print) {
      const popup = window.open("", "_blank", "width=1100,height=760");
      if (!popup) return window.alert(popupMessage);
      popup.opener = null;
      popup.document.open();
      popup.document.write(`<!doctype html><html lang="${language}"><meta charset="utf-8"><title>${printHtml(title)}</title>
        <style>@page{size:landscape;margin:12mm}body{font:10pt system-ui;color:#182331}h1{font-size:16pt}
        table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:5px;vertical-align:top;overflow-wrap:anywhere}
        th{border-bottom:2px solid}td{border-bottom:1px solid #ccc}tr{break-inside:avoid}
        tr.service td{border-top:2px solid #555}td:first-child{font-weight:600}</style>
        <h1>${printHtml(title)} (${rows.length})</h1>
        <p class="rehearsal-timing">${printHtml(timing)}</p>
        <table><thead><tr>${headings.map(label => "<th>" + printHtml(label) + "</th>").join("")}</tr></thead>
        <tbody>${rows.map((row, i) => '<tr class="' + (occurrences[i - 1]?.event.id !== occurrences[i].event.id ? "service" : "") + '">' +
          row.map(value => "<td>" + printHtml(value) + "</td>").join("") + "</tr>").join("")}</tbody></table></html>`);
      popup.document.close();
      popup.print();
      return;
    }
    const csv = "\uFEFF" + [headings, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "rehearsal-list.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const pending = new Map<ServiceEvent, Set<number>>();
  if (onPendingDraft && (!activeIssue || activeIssue === "awaiting")) {
    for (const { services } of visible) for (const [event, cues] of services) {
      for (const cue of cues) for (const { kind, index } of cue.issues) {
        if (kind !== "awaiting" || index === undefined || (selected && event.positions?.[index]?.contactId !== selected)) continue;
        const slots = pending.get(event) ?? new Set<number>();
        slots.add(index);
        pending.set(event, slots);
      }
    }
  }
  const drafts: { event: ServiceEvent; index: number }[][] = [];
  let eventCount = 0;
  for (const event of events) {
    const slots = pending.get(event);
    if (!slots) continue;
    const eligible = pendingStaffIndexes(event, contacts);
    const indexes = [...slots].filter(index => eligible.has(index));
    if (!indexes.length) continue;
    if (eventCount++ % 10 === 0) drafts.push([]);
    drafts[drafts.length - 1].push(...indexes.map(index => ({ event, index })));
  }
  const notesEvent = serviceOptions.get(serviceId) ?? (!serviceId && serviceOptions.size === 1 ? events.find(e => serviceOptions.has(e.id)) : undefined);
  return <details onToggle={e => setExpanded(e.currentTarget.open)} className={personal ? "personal-service-songs" : "marked-service-songs"}>
    <summary>{title} ({visible.length}{(selected || serviceId || cueRole || activeIssue || music.musicScope || musicFilter || linkFilter || terms.length > 0) && " / " + groups.size})</summary>
    <label>
      {{ en: "Search songs, arrangements and cues", de: "Lieder, Arrangements und Ablaufpunkte suchen",
        fr: "Rechercher des chants, versions et éléments", it: "Cerca canti, arrangiamenti e voci" }[language]}
      <input type="search" className="rehearsal-search" value={search} onChange={event => setSearch(event.currentTarget.value)} />
    </label>
    {(people.size > 0 || selected) && <label>
      {({ en: "Responsible person", de: "Verantwortliche Person", fr: "Responsable", it: "Responsabile" })[language]}
      <select value={selected} onChange={e => setPersonId(e.target.value)}>
        <option value="">{({ en: "Everyone", de: "Alle", fr: "Tous", it: "Tutti" })[language]}</option>
        {selected && !people.has(selected) && <option value={selected} disabled>
          {({ en: "No matching duties", de: "Keine passenden Dienste", fr: "Aucune affectation", it: "Nessun incarico" })[language]}
        </option>}
        {[...people].sort((a, b) => a[1].localeCompare(b[1], language)).map(([id, name]) =>
          <option key={id} value={id} data-no-translate>{name}</option>)}
      </select>
    </label>}
    {(cueRoles.size > 0 || cueRole) && <label>
      {{ en: "Run-sheet role", de: "Dienst im Ablaufplan", fr: "Rôle du déroulé", it: "Ruolo in scaletta" }[language]}
      <select className="rehearsal-role" value={cueRole} onChange={e => setCueRole(e.target.value)}>
        <option value="">{{ en: "All roles", de: "Alle Dienste", fr: "Tous les rôles", it: "Tutti i ruoli" }[language]}</option>
        {cueRole && !cueRoles.has(cueRole) && <option value={cueRole} disabled>— (0)</option>}
        {[...cueRoles].sort((a,b) => a[1].localeCompare(b[1], language)).map(([key, label]) =>
          <option key={key} value={key} data-no-translate>{label}</option>)}
      </select>
    </label>}
    {(counts.size > 0 || activeIssue) && <label>
      {({ en: "Staffing", de: "Besetzung", fr: "Affectations", it: "Assegnazioni" })[language]}
      <select className="song-staffing-filter" value={activeIssue ?? ""} onChange={e => setIssue(e.target.value)}>
        <option value="">{({ en: "All cues", de: "Alle Ablaufpunkte", fr: "Tous les éléments", it: "Tutte le voci" })[language]}</option>
        {activeIssue && !counts.has(activeIssue as keyof typeof labels) && <option value={activeIssue} disabled>
          {labels[activeIssue as keyof typeof labels]} (0)
        </option>}
        {[...counts].map(([kind, count]) => <option key={kind} value={kind}>{labels[kind]} ({count})</option>)}
      </select>
    </label>}
    {music.controls}
    <label>{musicLabel}
      <select className="song-details-filter" value={musicFilter} onChange={e => setMusicFilter(e.target.value)}>
        <option value="">{allMusic} ({matching.length})</option>
        {musicOptions.map(([value, label]) => <option key={value} value={value}>
          {label} ({matching.filter(({ group, services }) =>
            services.some(([, cues]) => cues.some(cue => matchesMusic(group.gaps, cue, value)))).length})
        </option>)}
      </select>
    </label>
    <label>{linksLabel}
      <select className="rehearsal-link-filter" value={linkFilter} onChange={e => setLinkFilter(e.target.value)}>
        <option value="">{anyLinks} ({arrangements.length})</option>
        {Object.entries(linkOptions).map(([key, label]) => <option key={key} value={key}>
          {label} ({arrangements.filter(entry => entry.links[key as keyof typeof linkOptions]).length})
        </option>)}
      </select>
    </label>
    {(serviceOptions.size > 1 || serviceId) && <select className="rehearsal-service" aria-label={allServices}
      value={serviceId} onChange={e => setServiceId(e.currentTarget.value)}>
      <option value="">{allServices}</option>
      {serviceId && !serviceOptions.has(serviceId) && <option disabled value={serviceId}>{missingService}</option>}
      {[...serviceOptions.values()].sort(orderServices).map(event => <option key={event.id} value={event.id} data-no-translate>
        {eventLabel(event)}
      </option>)}
    </select>}
    {occurrences.length > 0 && <select className="rehearsal-jump" aria-label={jump} value="" onChange={e => {
      const item = occurrences[Number(e.currentTarget.value) - 1];
      if (item) openCue(item.event, item.cue.index, item.group.song.id);
    }}>
      <option value="">{jump}</option>
      {occurrences.map(({ event, cue, group }, i) => <option key={event.id + ":" + cue.index} value={i + 1} data-no-translate>
        {eventLabel(event)} · {cue.label} · {group.song.title}
      </option>)}
    </select>}
    <p className="rehearsal-timing" role="status">{timing}</p>
    {expanded && notesEvent && !notesEvent.cancelledAt && occurrences.some(({cue}) => notesEvent.timePlan?.[cue.index]?.agendaItemId) &&
      <RehearsalTeamNotes key={JSON.stringify([departmentId, notesEvent.id, notesEvent.sharedAgendaSourceId])}
        event={notesEvent} noteView={noteView?.(notesEvent)} departmentId={departmentId} openCue={openCue}
        cues={occurrences.map(({cue,group}) => ({index:cue.index, label:cue.label, songId:group.song.id}))} />}
    <button type="button" className="button button-secondary rehearsal-export" disabled={!visible.length}
      onClick={() => exportRehearsal(false)}>{exportLabel}</button>
    <button type="button" className="button button-secondary rehearsal-print" disabled={!visible.length}
      onClick={() => exportRehearsal(true)}>{printLabel}</button>
    {onPendingDraft && drafts.map((draft, index) => <button key={draft[0].event.id} type="button" className="button button-secondary song-reminder-draft"
      onClick={() => onPendingDraft(draft)}>
      {({ en: "Prepare song duty reminders", de: "Erinnerungen für Lieddienste vorbereiten",
        fr: "Préparer les rappels des chants", it: "Prepara promemoria per i canti" })[language]} ({draft.length})
      {drafts.length > 1 && <bdi data-no-translate> · {index + 1}/{drafts.length} · {draft[0].event.eventDate} – {draft[draft.length - 1].event.eventDate}</bdi>}
    </button>)}
    {visible.map(({ key, group, services }) => {
      return <div key={key} className="event-duty-quick-filters">
        <button type="button" className="staffing-person-link"
          onClick={e => openSong(services[0][0].id, group.song.id, group.unavailable ? null : group.arrangement?.id, e.currentTarget)}>
          <bdi data-no-translate>{group.label}</bdi>
        </button>
        {group.gaps.length > 0 && <strong className="song-detail-warnings">{warningText(group.gaps)}</strong>}
        {services.map(([event, cues]) => <div key={event.id} className="song-service-cues">
          <button type="button" className="button button-secondary" onClick={() => openEvent(event)}>
            <bdi data-no-translate>{eventLabel(event)}</bdi> × {cues.length}
          </button>
          {cues.map(cue => <div key={cue.index}>
            <button type="button" className="song-run-sheet-cue"
              aria-label={eventLabel(event) + " · " + cue.label} onClick={() => openCue(event, cue.index, group.song.id)}>
              <bdi data-no-translate>{cue.label}</bdi>
            </button>
            {cue.unscheduled && <strong> · {missingSlotLabels[language]}</strong>}
            {cue.overrun && <strong> · {overrun} {cue.overrun}</strong>}
            <small><bdi data-no-translate>{cue.roles}</bdi>{cue.roles && cue.assigned.length > 0 && " · "}
              <ServicePlanPeople people={cue.assigned} openPerson={openPerson} />
            </small>
            {cue.issues.map(({ role, index, kind }) => index === undefined
              ? <small key={role} className="song-role-missing">{labels[kind]} · <bdi data-no-translate>{role}</bdi></small>
              : <button key={index} type="button" className="song-role-slot button-quiet"
                  onClick={() => openSlot?.(event, index)}>
                  {labels[kind]} · <bdi data-no-translate>{role} #{index + 1}</bdi>
                </button>)}
          </div>)}
        </div>)}
        {!group.unavailable && <RehearsalMaterials song={group.song} arrangement={group.arrangement}
          departmentId={departmentId} localFiles={localFiles} importedFiles={importedFiles} />}
      </div>;
    })}
  </details>;
}
