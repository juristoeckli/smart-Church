import { WorshipFiles } from "./WorshipFiles";
import { ChurchToolsArrangementFiles } from "./modules/churchtools-sync/ChurchToolsArrangementFiles";
import { formatArrangementDuration } from "./WorshipArrangementDuration";
import { useState } from "react";
import { effectiveServicePlanRoles, personalPlanMatcher, roleKey, servicePlanPeople, servicePlanResponsibilityText, servicePlanRoleAssignees } from "./service-plan-responsibility-ui";
import { ServicePlanPeople } from "./ServicePlanPeople";
import { staffingPlaceholder } from "./StaffingPerson";
import type { Contact, ServicePlanItem, ServicePosition, WorshipSong } from "@smart-church/contracts";
import { downloadAgendaView, printAgendaView } from "./print-agenda-view";
import { getActiveLanguage, translate } from "./i18n";
import { runSheetSections, songSegmentOverruns, songsWithoutScheduledMinutes, missingSlotLabels } from "./live-run-sheet-schedule";
import { missingDurationLabels, rehearsalSeconds, planSongFields, planArrangement, rehearsalLinks, servicePlanSongDetails } from "./service-plan-song-details";

const overrunLabels = {
  en: "Over scheduled time by", de: "Geplante Dauer überschritten um",
  fr: "Dépassement de la durée prévue de", it: "Supera la durata prevista di",
};

const pdfLabels = {
  en: ["Download song list (PDF)", "Could not create the PDF. Please retry."],
  de: ["Liedliste herunterladen (PDF)", "PDF konnte nicht erstellt werden. Bitte erneut versuchen."],
  fr: ["Télécharger les chants (PDF)", "Création du PDF impossible. Réessayez."],
  it: ["Scarica scaletta (PDF)", "Impossibile creare il PDF. Riprova."],
};

const roleLabels = {
  en: ["Song responsibility", "All roles", "My assignments"],
  de: ["Liedverantwortung", "Alle Dienste", "Meine Einsätze"],
  fr: ["Responsabilité musicale", "Tous les rôles", "Mes affectations"],
  it: ["Responsabilità musicale", "Tutti i ruoli", "I miei incarichi"],
};


const searchLabels = {
  en: ["Find a song, section, arrangement or person", "No matching songs"],
  de: ["Lied, Abschnitt, Arrangement oder Person suchen", "Keine passenden Lieder"],
  fr: ["Rechercher un chant, une section, un arrangement ou une personne", "Aucun chant correspondant"],
  it: ["Cerca un canto, una sezione, un arrangiamento o una persona", "Nessun canto corrispondente"],
};

const songListLabels = {
  en: ["Print song list", "Export songs (CSV)", "Section", "Item", "Allow pop-ups to print this list."],
  de: ["Liedliste drucken", "Lieder exportieren (CSV)", "Abschnitt", "Punkt", "Zum Drucken bitte Pop-ups erlauben."],
  fr: ["Imprimer les chants", "Exporter les chants (CSV)", "Section", "Élément", "Autorisez les fenêtres contextuelles pour imprimer la liste."],
  it: ["Stampa scaletta", "Esporta canti (CSV)", "Sezione", "Elemento", "Consenti i popup per stampare la scaletta."],
};

export function RehearsalMaterials({ song, arrangement, departmentId, localFiles, importedFiles }: {
  song: WorshipSong; arrangement?: WorshipSong["arrangements"][number];
  departmentId: string; localFiles: boolean; importedFiles: boolean;
}) {
  const active = song.active && arrangement?.active ? arrangement : undefined;
  const { chart, audio } = rehearsalLinks(song, active);
  const readOnly = { departmentId, csrfToken: "", canManage: false, canUpload: false };
  return <>
    {(chart || audio) && <div className="form-actions">
      {chart && <a href={chart} target="_blank" rel="noreferrer">{translate("events.chartLink")}</a>}
      {audio && <a href={audio} target="_blank" rel="noreferrer">{translate("events.audioLink")}</a>}
    </div>}
    {departmentId && localFiles && song.active && <WorshipFiles key={song.id} id={song.id} target="songs" {...readOnly} />}
    {departmentId && localFiles && active && <WorshipFiles key={"arr:" + active.id} id={active.id} target="arrangements" {...readOnly} />}
    {departmentId && importedFiles && active && <ChurchToolsArrangementFiles key={"ct:" + active.id}
      arrangementId={active.id} departmentId={departmentId} csrfToken="" />}
  </>;
}

const reviewLabels = {
  en: ["Song checks", "Missing key", "Missing tempo", "Missing time signature", "Unavailable arrangement", "Over scheduled time"],
  de: ["Liedprüfung", "Tonart fehlt", "Tempo fehlt", "Taktart fehlt", "Arrangement nicht verfügbar", "Zeitüberschreitung"],
  fr: ["Vérification des chants", "Tonalité manquante", "Tempo manquant", "Mesure manquante", "Arrangement indisponible", "Dépassement de durée"],
  it: ["Controllo brani", "Tonalità mancante", "Tempo mancante", "Metro mancante", "Arrangiamento non disponibile", "Durata superata"],
};
const checks = ["key", "tempo", "meter", "unavailable", "overrun", "duration", "unscheduled"] as const;
const reviewFilters = [...checks, "flagged", "clear"] as const;
type SongCheck = typeof reviewFilters[number];

export function EventSongSequence({ reviewMissing, onShowCue, plan, viewerContactId, positions = [], songs, timeAt, openSong, title, context, contacts = [], openPerson, departmentId, localFiles, importedFiles }: {
  departmentId: string;
  localFiles: boolean;
  importedFiles: boolean;
  reviewMissing?: boolean;
  onShowCue?: (index: number, trigger: HTMLButtonElement) => void;
  contacts?: Contact[];
  openPerson?: (id: string) => void;
  title: string;
  context: string;
  plan: ServicePlanItem[];
  positions?: ServicePosition[];
  viewerContactId?: string;
  songs: WorshipSong[];
  timeAt: (item: ServicePlanItem, index: number) => string;
  openSong: (id: string, arrangementId: string | null | undefined, item: ServicePlanItem) => void;
}) {
  const [personFilter, setPersonFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [roleLabel, allRoles, myRoles] = roleLabels[getActiveLanguage()];
  const [review, setReview] = useState<SongCheck>();
  const [reviewTitle, ...individualLabels] = reviewLabels[getActiveLanguage()];
  const checkLabels = [...individualLabels, missingDurationLabels[getActiveLanguage()], missingSlotLabels[getActiveLanguage()], ...{
    en: ["Any warning", "No warnings"],
    de: ["Mit Warnungen", "Ohne Warnungen"],
    fr: ["Avec avertissements", "Sans avertissement"],
    it: ["Con avvisi", "Senza avvisi"],
  }[getActiveLanguage()]];
  const [search, setSearch] = useState("");
  const [music, setMusic] = useState({ key: "", bpm: "", meter: "" });
  const [keyLabel, meterLabel, anyValue] = {
    en: ["Key", "Time signature", "All"], de: ["Tonart", "Taktart", "Alle"],
    fr: ["Tonalité", "Mesure", "Tout"], it: ["Tonalità", "Metro", "Tutti"]
  }[getActiveLanguage()];
  const [placeholder, noResults] = searchLabels[getActiveLanguage()];
  const [expanded, setExpanded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [print, download, section, itemLabel, warning] = songListLabels[getActiveLanguage()];
  const [pdf, failure] = pdfLabels[getActiveLanguage()];
  const [pdfState, setPdfState] = useState<"idle" | "working" | "failed">("idle");
  const overrunLabel = overrunLabels[getActiveLanguage()];
  const sections = runSheetSections(plan);
  const catalog = new Map(songs.map(song => [song.id, song]));
  const selections = plan.flatMap((item, index) => {
    if (!item.songId || item.isSectionHeading || item.songRestricted) return [];
    const song = catalog.get(item.songId);
    if (!song) return [];
    const arrangement = planArrangement(song, item.arrangementUnavailable ? null : item.arrangementId);

    const assignees = servicePlanPeople(item, positions, contacts);
    const duties = effectiveServicePlanRoles(item).join(", ");
    const description = servicePlanResponsibilityText(item, role =>
      servicePlanRoleAssignees({ title: item.title, position: role }, positions, contacts).map(name => staffingPlaceholder(name) ?? name));
    const people = [duties, assignees.map(person => staffingPlaceholder(person.name) ?? person.name).join(", "), description].filter(Boolean).join(" · ");
    const fields = planSongFields(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId);
    const values = {key: fields.key?.trim() ?? "", bpm: String(fields.bpm ?? ""), meter: fields.meter?.trim() ?? ""};
    return [{ item, index, song, arrangement, fields, values, people, assignees, duties, description, length: formatArrangementDuration(rehearsalSeconds(arrangement)) }];
  });
  const missing = reviewMissing ? plan.flatMap((item, index) =>
    item.songId && !item.songRestricted && !item.isSectionHeading && !catalog.has(item.songId) ? [index] : []) : [];
  if (!selections.length && !missing.length) return null;
  const missingLabel = {
    en: "Songs unavailable in this catalog", de: "In diesem Katalog nicht verfügbare Lieder",
    fr: "Chants indisponibles dans ce catalogue", it: "Brani non disponibili in questo catalogo",
  }[getActiveLanguage()];
  const unscheduled = songsWithoutScheduledMinutes(plan);
  const excess = songSegmentOverruns(plan, new Map(selections.map(({ index, arrangement }) =>
    [index, rehearsalSeconds(arrangement) ?? 0] as const)));
  const roles = new Map<string, string>();
  for (const { item } of selections) {
    for (const role of effectiveServicePlanRoles(item)) {
      if (!roles.has(roleKey(role))) roles.set(roleKey(role), role);
    }
  }
  const byPerson = new Map<string, { name: string; numbers: number[] }>();
  if (openPerson) selections.forEach(({ assignees }, index) => {
    for (const { id, name } of assignees) {
      if (!id) continue;
      const person = byPerson.get(id) ?? { name, numbers: [] as number[] };
      person.numbers.push(index + 1);
      byPerson.set(id, person);
    }
  });
  const selectedPerson = openPerson ? personFilter : "";
  const isMine = personalPlanMatcher(positions, viewerContactId);
  const hasMine = selections.some(({ item }) => isMine(item));
  const facets = (["key", "bpm", "meter"] as const).map(field => {
    const options = [...new Set(selections.map(entry => entry.values[field]).filter(Boolean))]
      .sort((a,b) => a.localeCompare(b, undefined, {numeric:true}));
    const label = {key:keyLabel, bpm:"BPM", meter:meterLabel}[field];
    return {field, label, options};
  });
  const musicScope = facets.filter(({field}) => music[field]).map(({field,label}) => label + " " + music[field]).join(" · ");
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = selections.map((entry, order) => ({
    ...entry, order, overrun: formatArrangementDuration(excess.get(entry.index)),
  })).filter(({ item, song, arrangement, people, assignees, values }) => {
    if (facets.some(({field}) => music[field] && values[field] !== music[field])) return false;
    if (selectedPerson && !assignees.some(person => person.id === selectedPerson)) return false;
    if (roleFilter === "mine" && !isMine(item)) return false;
    if (roleFilter.startsWith("role:") && !effectiveServicePlanRoles(item).some(role => roleFilter === "role:" + roleKey(role))) return false;
    if (!terms.length) return true;
    const details = servicePlanSongDetails(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage());
    const text = [sections.get(item), item.title, details, people].join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });
  const reviewed = matches.map(entry => {
    const { item, fields, arrangement, overrun } = entry;
    const unavailable = !!item.arrangementUnavailable || !!item.arrangementId && !arrangement?.active;
    const flags = {
      key: !unavailable && !fields.key?.trim(), tempo: !unavailable && !fields.bpm,
      meter: !unavailable && !fields.meter?.trim(), unavailable, overrun: Boolean(overrun),
      duration: !unavailable && !rehearsalSeconds(arrangement), unscheduled: unscheduled.has(entry.index),
    };
    const warnings = checks.flatMap((key, i) => flags[key] && key !== "overrun" ? [checkLabels[i]] : []);
    const flagged = checks.some(check => flags[check]);
    return { ...entry, checks: { ...flags, flagged, clear: !flagged }, warnings };
  });
  const entries = review ? reviewed.filter(entry => entry.checks[review]) : reviewed;
  const subset = entries.length < selections.length;
  const scope = subset || review || musicScope ? [translate("events.agendaSongs"), entries.length + " / " + selections.length,
    musicScope, review && checkLabels[reviewFilters.indexOf(review)]].filter(Boolean).join(" ") : "";
  const fileLabel = subset ? translate("events.agendaSongs") + "-" + entries.length + "-of-" + selections.length : translate("events.agendaSongs");
  function songTable() {
    const rows = entries.map(({ item, index, song, arrangement, warnings, overrun, people, length, order }) => ({
      cells: [
        String(order + 1), timeAt(item, index),
        { main: sections.get(item) || "", detail: item.title === song.title ? [] : [item.title] },
        { main: servicePlanSongDetails(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage()), detail: warnings },
        item.durationMinutes == null ? "" : String(item.durationMinutes), overrun ? { main: length, detail: [overrunLabel + " " + overrun] } : length, people,
      ],
    }));
    const headings = ["#", translate("events.time"), section + " / " + itemLabel, translate("events.songTitle"),
      translate("events.durationInMinutes"), translate("events.arrangementDuration"), translate("events.responsiblePeople")];
    return { headings, rows };
  }
  function printTable() {
    const { headings, rows } = songTable();
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const [column, text] of headings.entries()) {
      const cell = document.createElement("th");
      cell.textContent = text;
      if (column < 2) cell.dataset.printNoWrap = "true";
      header.append(cell);
    }
    const body = table.createTBody();
    for (const { cells } of rows) {
      const row = body.insertRow();
      for (const [column, value] of cells.entries()) {
        const cell = row.insertCell();
        if (column < 2) cell.dataset.printNoWrap = "true";
        cell.textContent = typeof value === "string" ? value : [value.main, ...value.detail].filter(Boolean).join("\n");
      }
    }
    return table;
  }
  async function exportPdf() {
    setPdfState("working");
    try {
      const label = scope || translate("events.agendaSongs");
      const { headings, rows } = songTable();
      const { downloadServiceTablePdf } = await import("./service-table-pdf");
      await downloadServiceTablePdf({ title, context: [context, label], headings, rows,
        widths: ["5%", "9%", "17%", "28%", "10%", "12%", "19%"] }, [title, context, fileLabel].join("-"));
      setPdfState("idle");
    } catch {
      setPdfState("failed");
    }
  }
  function exportTable() {
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const text of ["#", translate("events.time"), section, itemLabel, translate("events.songTitle"),
      translate("events.arrangement"), translate("events.songKeyFilter"), translate("events.arrangementTempo"),
      translate("events.arrangementMeter"), translate("events.durationInMinutes"), translate("events.arrangementDuration"), overrunLabel + " (m:ss)", translate("events.responsiblePeople"), reviewTitle]) {
      const cell = document.createElement("th");
      cell.textContent = text;
      header.append(cell);
    }
    const body = table.createTBody();
    entries.forEach(({ item, index, song, arrangement, warnings, overrun, people, length, order }) => {
      const row = body.insertRow();
      const fields = planSongFields(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage());
      for (const value of [order + 1, timeAt(item, index), sections.get(item), item.title, song.title,
        fields.name, fields.key, fields.bpm, fields.meter, item.durationMinutes, length, overrun, people, warnings.join(" · ")]) {
        row.insertCell().textContent = String(value ?? "");
      }
    });
    return table;
  }
  return <details id="event-detail-songs" className="event-details-section" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{translate("events.agendaSongs")} ({terms.length || roleFilter || selectedPerson || review || musicScope ? entries.length + " / " : ""}{selections.length}){missing.length > 0 && " · " + missingLabel + " (" + missing.length + ")"}</summary>
    {expanded && missing.length > 0 && <ul className="unavailable-song-cues">{missing.map(index =>
      <li key={index}>{onShowCue && <button type="button" className="staffing-person-link"
        onClick={event => onShowCue(index, event.currentTarget)}>
        {({ en: "Show in run sheet", de: "Im Ablauf anzeigen", fr: "Voir dans le déroulé", it: "Mostra nella scaletta" })[getActiveLanguage()]}
      </button>} #{index + 1} · {timeAt(plan[index], index)}</li>)}</ul>}
    {expanded && (roles.size > 0 || hasMine || roleFilter) && <label>{roleLabel}
      <select value={roleFilter} onChange={event => setRoleFilter(event.currentTarget.value)}>
        <option value="">{allRoles}</option>
        {(hasMine || roleFilter === "mine") && <option value="mine">{myRoles}</option>}
        {roleFilter.startsWith("role:") && !roles.has(roleFilter.slice(5)) &&
          <option disabled value={roleFilter}>{noResults}</option>}
        {Array.from(roles, ([key, name]) => <option key={key} value={"role:" + key} data-no-translate>{name}</option>)}
      </select>
    </label>}
    {expanded && (byPerson.size > 0 || selectedPerson) && <label>{translate("events.responsiblePeople")}
      <select value={selectedPerson} onChange={event => setPersonFilter(event.currentTarget.value)}>
        <option value="">{({ en: "All people", de: "Alle Personen", fr: "Toutes les personnes", it: "Tutte le persone" })[getActiveLanguage()]}</option>
        {selectedPerson && !byPerson.has(selectedPerson) && <option disabled value={selectedPerson}>{noResults}</option>}
        {[...byPerson].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, person]) =>
          <option value={id} key={id} data-no-translate>{person.name} · #{person.numbers.join(", #")}</option>)}
      </select>
    </label>}
    {expanded && facets.map(({field, label, options}) => (music[field] || options.length > 1 ||
      (options.length === 1 && selections.some(entry => !entry.values[field]))) &&
      <label key={field}>{label}
        <select data-song-field={field} value={music[field]} onChange={event => setMusic({...music, [field]: event.currentTarget.value})}>
          <option value="">{anyValue}</option>
          {music[field] && !options.includes(music[field]) && <option value={music[field]} disabled>{noResults}</option>}
          {options.map(value => <option data-no-translate key={value} value={value}>{value}</option>)}
        </select>
      </label>)}
    {expanded && selections.length > 0 && <input type="search" aria-label={placeholder} placeholder={placeholder}
      value={search} onChange={event => setSearch(event.currentTarget.value)} />}
    {expanded && (review || reviewed.some(entry => entry.checks.flagged)) &&
      <div className="form-actions" role="group" aria-label={reviewTitle}>
        {reviewFilters.map((check, index) => {
          const count = reviewed.filter(entry => entry.checks[check]).length;
          if (!count && check !== review) return null;
          return <button key={check} type="button" aria-pressed={review === check}
            className={review === check ? "button button-primary" : "button button-secondary"}
            onClick={() => setReview(review === check ? undefined : check)}>{checkLabels[index]} ({count})</button>;
        })}
      </div>}
    {expanded && selections.length > 0 && !entries.length && <p role="status">{noResults}</p>}
    {expanded && entries.length > 0 && <div className="form-actions">
      <button className="button button-secondary" type="button" onClick={() => setBlocked(!printAgendaView(printTable(), title, [context, scope].filter(Boolean).join(" · ")))}>{print}</button>
      <button className="button button-secondary" type="button" onClick={() => downloadAgendaView(exportTable(), [title, context, fileLabel].join("-"))}>{download}</button>
      <button className="button button-secondary" type="button" disabled={pdfState === "working"}
        onClick={exportPdf}>{pdf}</button>
      {pdfState === "failed" && <p role="alert">{failure}</p>}
      {blocked && <p role="alert">{warning}</p>}
    </div>}
    {expanded && <ol>{entries.map(({ item, index, song, arrangement, warnings, overrun, people, assignees, duties, description, length, order }) => {
      const context = [timeAt(item, index), item.durationMinutes != null && item.durationMinutes + " " + translate("events.minuteSuffix"),
        sections.get(item), item.title !== song.title && item.title].filter(Boolean);
      return <li value={order + 1} key={item.agendaItemId ?? index}>
        {context.length > 0 && <div data-no-translate>{context.join(" · ")}</div>}
        <button type="button" className="staffing-person-link" data-no-translate
          onClick={() => openSong(song.id, item.arrangementUnavailable ? null : arrangement?.id ?? item.arrangementId, item)}>{servicePlanSongDetails(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage())}</button>
        {length && <small> · {translate("events.arrangementDurationValue").replace("{duration}", length)}</small>}
        {warnings.length > 0 && <div><strong>{warnings.join(" · ")}</strong></div>}
        {overrun && <div><strong>{overrunLabel} {overrun}</strong></div>}
        {people && <div data-no-translate>
          {duties}{duties && assignees.length > 0 && " · "}
          <ServicePlanPeople people={assignees} openPerson={openPerson} />
          {description && (duties || assignees.length > 0) && " · "}{description}
        </div>}
        {onShowCue && <button className="button button-quiet" type="button"
          onClick={event => onShowCue(index, event.currentTarget)}>
          {({ en: "Show in run sheet", de: "Im Ablauf anzeigen", fr: "Voir dans le déroulé", it: "Mostra nella scaletta" })[getActiveLanguage()]}
        </button>}
        <RehearsalMaterials song={song} arrangement={arrangement} departmentId={departmentId}
          localFiles={localFiles} importedFiles={importedFiles} />
      </li>;
    })}</ol>}
  </details>;
}
