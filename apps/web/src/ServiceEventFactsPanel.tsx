import { useEventDraft, type EventDraftRef } from "./use-event-draft";
import { useEffect, useState, type FormEvent } from "react";
import { serviceEventBuiltInFactKeys, type ServiceEventFactSelection, type ServiceEventFactDefinition, type ServiceEventFacts, type ServiceEventFactsPeriod } from "@smart-church/contracts";
import { builtInEventFactLabel } from "./EventFactSelectionFields";
import { changeLabels, factChange, previousYearMonth } from "./event-fact-change";
import { getActiveLanguage, translate } from "./i18n";
import { ImportedEventFactsComparison } from "./modules/churchtools-sync/ImportedEventFactsComparison";

const definitionsPath = "/api/events/recorded-fact-definitions";
const numberPattern = "-?(?:0|[1-9][0-9]{0,8})(?:\\.[0-9]{1,3})?";

type SavedFacts = ServiceEventFactSelection & { revision?: string; facts: ServiceEventFacts; editable: boolean; importedEvent?: boolean };
type ChurchToolsFact = { id: string; label: string; kind: "number" | "select"; unit?: string | null; value: string };
type Draft = { visitors: string; firstTimeVisitors: string; amount: string; currency: string };

async function readSavedFacts(response: Response) {
  return validateSavedFacts(await readJson<SavedFacts>(response));
}

function validateSavedFacts(value: SavedFacts) {
  if (!value?.facts || typeof value.facts !== "object" || Array.isArray(value.facts) ||
      typeof value.editable !== "boolean" ||
      (value.builtInFactKeys != null && !Array.isArray(value.builtInFactKeys)) ||
      (value.factDefinitionIds != null && !Array.isArray(value.factDefinitionIds))) {
    throw new Error("Event facts are unavailable.");
  }
  return value;
}

function FactConflict({ previous, latest, draft, custom, definitions, resolve }: {
  previous: SavedFacts; latest: SavedFacts; draft: Draft; custom: Record<string,string | null>;
  definitions: ServiceEventFactDefinition[];
  resolve: (draft: Draft, custom: Record<string,string | null>) => void;
}) {
  const [choices, setChoices] = useState<Record<string, "saved" | "draft">>({});
  const changedFields = JSON.stringify(previous.builtInFactKeys) !== JSON.stringify(latest.builtInFactKeys)
    || JSON.stringify(previous.factDefinitionIds) !== JSON.stringify(latest.factDefinitionIds);
  const before = toDraft(previous.facts);
  const current = toDraft(latest.facts);
  const merged = { ...draft };
  const retained = { ...custom };
  const differences: { id:string; label:string; saved:string; mine:string; conflict:boolean }[] = [];
  function useSaved(id:string, label:string, old:string, saved:string, mine:string) {
    if (old === saved) return false;
    const conflict = !changedFields && mine !== old && mine !== saved;
    differences.push({id,label,saved,mine,conflict});
    return !conflict || choices[id] === "saved";
  }
  for (const field of ["visitors","firstTimeVisitors"] as const) {
    if (useSaved(field, builtInEventFactLabel(field), before[field], current[field], draft[field])) merged[field] = current[field];
  }
  const amount = (value: Draft) => [value.amount,value.currency].join(" ").trim();
  if (useSaved("collection", builtInEventFactLabel("collection"), amount(before), amount(current), amount(draft))) {
    merged.amount = current.amount;
    merged.currency = current.currency;
  }
  for (const field of definitions) {
    const old = previous.facts.custom?.[field.id] ?? "";
    const saved = latest.facts.custom?.[field.id] ?? "";
    const mine = Object.hasOwn(custom,field.id) ? custom[field.id] ?? "" : old;
    if (useSaved(field.id,field.label,old,saved,mine)) delete retained[field.id];
  }
  return <section className="facts-conflict">
    <h4 role="alert">Recorded facts changed while you were editing.</h4>
    {changedFields ? <p>The event uses a different set of fields. Loading the latest facts discards this draft.</p>
      : <p>Review the saved changes. Your other edits will stay in the form.</p>}
    {differences.map(({id,label,saved,mine,conflict}) => <fieldset key={id}>
      <legend>{label}</legend>
      {conflict ? (["saved","draft"] as const).map(choice => <label className="event-registration-toggle" key={choice}>
        <input type="radio" name={"fact-choice-" + id} value={choice} checked={choices[id] === choice}
          onChange={() => setChoices({...choices,[id]:choice})} />
        {choice === "saved" ? "Saved" : "My draft"} · {(choice === "saved" ? saved : mine) || "No value"}
      </label>) : <span>Saved · {saved || "No value"}</span>}
    </fieldset>)}
    <button type="button" className="button button-secondary"
      disabled={differences.some(row => row.conflict && !choices[row.id])}
      onClick={() => resolve(changedFields ? current : merged, changedFields ? {} : retained)}>
      {changedFields ? "Discard draft and load latest facts" : "Update draft for review"}
    </button>
  </section>;
}

function toDraft(facts: ServiceEventFacts): Draft {
  return { visitors: String(facts.visitors ?? ""), firstTimeVisitors: String(facts.firstTimeVisitors ?? ""),
    amount: facts.collection?.amount ?? "", currency: facts.collection?.currency ?? "" };
}

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Event facts are unavailable.");
  return result;
}

function ManageFactDefinitions({ departmentId, csrfToken, definitions, onChanged }: {
  departmentId: string; csrfToken: string; definitions: ServiceEventFactDefinition[]; onChanged: (field: ServiceEventFactDefinition) => void;
}) {
  const empty = { label: "", kind: "number", unit: "", options: "", sortOrder: "" } as const;
  const [draft, setDraft] = useState<{ label: string; kind: ServiceEventFactDefinition["kind"]; unit: string; options: string; sortOrder: string }>(empty);
  const [editing, setEditing] = useState<ServiceEventFactDefinition>();
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function editDefinition(field: ServiceEventFactDefinition) {
    setError(""); setStatus(""); setConfirmArchive("");
    setEditing(field);
    setDraft({ label: field.label, kind: field.kind, unit: field.unit ?? "", options: field.options.join("\n"),
      sortOrder: String(field.sortOrder ?? "") });
  }

  function clearEditor() {
    setDraft(empty);
    setEditing(undefined);
  }

  async function change(archive?: ServiceEventFactDefinition) {
    setError(""); setStatus(""); setBusy(true);
    const body = { label: draft.label, kind: draft.kind, sortOrder: draft.sortOrder ? Number(draft.sortOrder) : null,
      ...(draft.kind === "number" ? { unit: draft.unit } : { options: draft.options.split(/\r?\n/).map(line => line.trim()).filter(Boolean) }),
      ...(editing ? { expectedRevision: editing.revision } : {}),
    };
    const endpoint = archive ? definitionsPath + "/" + archive.id + "/archive" : editing ? definitionsPath + "/" + editing.id : definitionsPath;
    try {
      const response = await fetch(endpoint, {
        method: !archive && editing ? "PUT" : "POST", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(archive ? {} : { "Content-Type": "application/json" }) },
        ...(archive ? {} : { body: JSON.stringify(body) }),
      });
      onChanged(await readJson<ServiceEventFactDefinition>(response));
      if (!archive || archive.id === editing?.id) clearEditor();
      setConfirmArchive("");
      setStatus(archive ? "Fact archived." : editing ? translate("events.factUpdated") : "Fact added.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not update the fact definition."); }
    finally { setBusy(false); }
  }

  return <details className="event-details-section">
    <summary>Manage custom facts</summary>
    <p>{translate("events.factDefinitionHistoryHelp")}</p>
    <ul>{definitions.map(field => <li key={field.id}>{field.label}{field.archivedAt ? " · Archived" : confirmArchive === field.id
      ? <><button className="button button-secondary" type="button" disabled={busy} onClick={() => void change(field)}>Confirm archive</button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setConfirmArchive("")}>Keep active</button></>
      : <><button className="button button-secondary" type="button" disabled={busy} onClick={() => editDefinition(field)}>
        {translate("events.factEditDefinition").replace("{label}", field.label)}</button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setConfirmArchive(field.id)}>Archive</button></>}</li>)}</ul>
    <form onSubmit={event => { event.preventDefault(); void change(); }}>
      <fieldset disabled={busy}>
        <label>Fact name<input required maxLength={80} value={draft.label} onChange={event => setDraft({ ...draft, label: event.target.value })} /></label>
        <label>{translate("events.factSortOrder")}<input type="number" min={0} max={10000} step={1} value={draft.sortOrder}
          onChange={event => setDraft({ ...draft, sortOrder: event.target.value })} /></label>
        <label>Fact type<select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value === "select" ? "select" : "number" })}>
          <option value="number">Number</option><option value="select">Select</option>
        </select></label>
        {draft.kind === "number" ? <label>Unit (optional)<input maxLength={24} value={draft.unit} onChange={event => setDraft({ ...draft, unit: event.target.value })} /></label>
          : <label>Options (one per line)<textarea required maxLength={1620} value={draft.options} onChange={event => setDraft({ ...draft, options: event.target.value })} /></label>}
      </fieldset>
      <div className="button-row">
        <button className="button button-secondary" type="submit" disabled={busy}>{editing ? translate("events.factSaveDefinition") : "Add fact"}</button>
        {editing && <button className="button button-secondary" type="button" disabled={busy} onClick={() => { clearEditor(); setError(""); }}>
          {translate("events.factCancelEdit")}</button>}
      </div>
    </form>
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
  </details>;
}

function FactCalendars({ calendars, calendarIds, setCalendarIds, busy = false }: { calendars: { id: string; name: string }[]; calendarIds: string[]; setCalendarIds: React.Dispatch<React.SetStateAction<string[]>>; busy?: boolean }) {
  if (!calendars.length) return null;
  return <details className="event-facts-calendars">
      <summary>{translate("events.factsExportCalendars")} · {calendarIds.length
        ? translate("events.factsCalendarCount").replace("{count}", String(calendarIds.length))
        : translate("events.factsAllCalendars")}</summary>
      <fieldset>
        <legend className="sr-only">{translate("events.factsExportCalendars")}</legend>
        {calendars.map(({ id, name }) => {
          const selected = calendarIds.includes(id);
          return <label key={id} className="event-registration-toggle"><input type="checkbox" checked={selected}
            disabled={busy || (!selected && calendarIds.length >= 20)}
            onChange={event => {
              const checked = event.currentTarget.checked;
              setCalendarIds(current => checked ? [...current, id] : current.filter(value => value !== id));
            }} /><span>{name}</span></label>;
        })}
        {calendars.length > 20 && <small>{translate("events.factsCalendarLimit")}</small>}
        {calendarIds.length > 0 && <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => setCalendarIds([])}>{translate("events.factsClearCalendars")}</button>}
      </fieldset>
    </details>;
}

function AttendanceColumns({ checked, onChange, busy }: { checked: boolean; onChange: (checked: boolean) => void; busy: boolean }) {
  return <label className="event-registration-toggle"><input type="checkbox" className="facts-attendance-columns"
    checked={checked} disabled={busy} onChange={event => onChange(event.currentTarget.checked)} />
    <span>{{ en: "Include attendance columns", de: "Anwesenheitsspalten einschliessen",
      fr: "Inclure les colonnes de présence", it: "Includi le colonne delle presenze" }[getActiveLanguage()]}</span></label>;
}

async function downloadEventFacts(departmentId: string, from: string, to: string, calendarIds: string[],
  exportChurchTools = false, includeCancelled = false, includeEmpty = false, eventIds?: string[], includeAttendance = false) {
  const parameters = new URLSearchParams({ from, to });
  if (eventIds) parameters.set("eventIds", eventIds.join(","));
  if (exportChurchTools && includeCancelled) parameters.set("includeCancelled", "true");
  if (!exportChurchTools && calendarIds.length) parameters.set("calendarIds", calendarIds.join(","));
  if (!exportChurchTools && includeAttendance) parameters.set("includeAttendance", "true");
  if (!exportChurchTools && includeEmpty) parameters.set("includeEmpty", "true");
  const path = exportChurchTools ? "/api/modules/sync/churchtools/recorded-event-facts-export" : "/api/events/recorded-facts-export";
  const response = await fetch(path + "?" + parameters, { headers: { "x-department-id": departmentId } });
  if (!response.ok) await readJson(response);
  if (eventIds && response.headers.get("X-Event-Selection") !== "marked") throw new Error("Server does not support selected events.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `${eventIds ? "marked-" : exportChurchTools ? "churchtools-" : ""}event-facts-${from}-to-${to}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type ReviewEvent = import("@smart-church/contracts").ServiceEvent;
type ReviewCounts = { id: string; visitors: number | null; attendance: number | null; adults: number | null; children: number | null };
type CountEditor = (event: ReviewEvent, counts: { adults: number; children: number } | null) => void;

function MarkedCountReview({ events, departmentId, openEvent, editCounts, editing }: {
  editCounts: CountEditor;
  events: ReviewEvent[]; departmentId: string; openEvent: (event: ReviewEvent) => void; editing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState("all");
  const [counts, setCounts] = useState<Map<string, ReviewCounts> | null>();
  const ids = events.map(event => event.id).join(",");
  const [title, attendance, difference, missing, different, all, refresh, unavailable, loading] = {
    en: ["Review marked attendance", "Attendance", "Visitors − attendance", "Missing counts", "Different counts", "All", "Refresh", "Counts unavailable", "Loading…"],
    de: ["Markierte Anwesenheiten prüfen", "Anwesenheit", "Besucher − Anwesenheit", "Fehlende Zahlen", "Abweichende Zahlen", "Alle", "Aktualisieren", "Zahlen nicht verfügbar", "Laden…"],
    fr: ["Vérifier les présences sélectionnées", "Présences", "Visiteurs − présences", "Données manquantes", "Écarts", "Tout", "Actualiser", "Données indisponibles", "Chargement…"],
    it: ["Verifica presenze selezionate", "Presenze", "Visitatori − presenze", "Dati mancanti", "Differenze", "Tutti", "Aggiorna", "Dati non disponibili", "Caricamento…"],
  }[getActiveLanguage()];
  useEffect(() => {
    setCounts(undefined);
    if (!open || editing) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/events/recorded-facts-review?" + new URLSearchParams({ eventIds: ids }),
          { headers: { "x-department-id": departmentId }, signal: controller.signal });
        if (!response.ok) throw Error();
        const result = await response.json() as { events: ReviewCounts[] };
        const valid = (n: number | null) => n === null || (Number.isSafeInteger(n) && n >= 0);
        if (!Array.isArray(result.events) || !result.events.every(row => typeof row.id === "string" &&
          valid(row.visitors) && valid(row.attendance) && valid(row.adults) && valid(row.children) &&
          (row.attendance === null ? row.adults === null && row.children === null :
            row.adults !== null && row.children !== null && row.adults + row.children === row.attendance))) throw Error();
        if (!controller.signal.aborted) setCounts(new Map(result.events.map(row => [row.id, row])));
      } catch { if (!controller.signal.aborted) setCounts(null); }
    })();
    return () => controller.abort();
  }, [departmentId, ids, open, editing, attempt]);
  const rows = events.map(event => {
    const row = counts?.get(event.id);
    const delta = row?.visitors != null && row.attendance != null ? row.visitors - row.attendance : null;
    return { event, row, delta, state: !row ? "unavailable" : delta === null ? "missing" : delta ? "different" : "equal" };
  });
  const shown = rows.filter(row => filter === "all" || row.state === filter);
  return <details className="marked-count-review" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{title} ({events.length})</summary>
    {open && !editing && <>
      <button type="button" className="button button-secondary" disabled={counts === undefined}
        onClick={() => setAttempt(value => value + 1)}>{refresh}</button>
      {!counts ? <p role="status">{counts === null ? unavailable : loading}</p> : <>
        <label>{title}<select value={filter} onChange={e => setFilter(e.currentTarget.value)}>
          {Object.entries({ all, missing, different, unavailable }).map(([key, label]) =>
            <option key={key} value={key}>{label} ({key === "all" ? rows.length : rows.filter(r => r.state === key).length})</option>)}
        </select></label>
        <div className="table-scroll"><table className="people-table">
          <thead><tr><th>{title}</th><th>{builtInEventFactLabel("visitors")}</th><th>{attendance}</th><th>{difference}</th></tr></thead>
          <tbody>{shown.map(({ event, row, delta }) => <tr key={event.id}>
            <th scope="row"><button type="button" className="staffing-person-link" disabled={!row} data-no-translate
              onClick={() => openEvent(event)}>{[event.eventDate, event.startTime, event.title].filter(Boolean).join(" · ")}</button>
              {row && !event.importedFrom && <button type="button" className="button button-quiet review-edit-attendance"
                aria-label={[translate("events.recordAttendance"), event.eventDate, event.startTime, event.title].filter(Boolean).join(" · ")}
                onClick={() => editCounts(event, row.adults === null || row.children === null ? null :
                  { adults: row.adults, children: row.children })}>{translate("events.recordAttendance")}</button>}
            </th>
            {row ? <><td>{row.visitors ?? "—"}</td><td>{row.attendance ?? "—"}</td><td>{delta ?? "—"}</td></>
              : <td colSpan={3}>{unavailable}</td>}
          </tr>)}</tbody>
        </table></div>
      </>}
    </>}
  </details>;
}

export function MarkedFactsDownload({ departmentId, events, openEvent, editCounts, editing }: {
  editCounts: CountEditor;
  departmentId: string; events: ReviewEvent[]; openEvent: (event: ReviewEvent) => void; editing: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [includeEmpty, setIncludeEmpty] = useState(true);
  const [attendanceColumns, setAttendanceColumns] = useState(false);
  const selected = events.filter(event => !event.cancelledAt);
  if (!selected.length) return null;
  const [label, limit] = {
    en: ["Export marked event facts", "Select up to 100 events"],
    de: ["Fakten markierter Anlässe exportieren", "Bis zu 100 Anlässe auswählen"],
    fr: ["Exporter les statistiques des événements sélectionnés", "Sélectionnez 100 événements au maximum"],
    it: ["Esporta dati degli eventi selezionati", "Seleziona al massimo 100 eventi"],
  }[getActiveLanguage()];
  async function download() {
    setBusy(true);
    setError("");
    try {
      const dates = selected.map(event => event.eventDate).sort();
      await downloadEventFacts(departmentId, dates[0], dates[dates.length - 1], [], false, false, includeEmpty, selected.map(event => event.id), attendanceColumns);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not export event facts.");
    } finally { setBusy(false); }
  }
  return <>
    <label className="event-registration-toggle">
      <input type="checkbox" className="marked-facts-empty" checked={includeEmpty} disabled={busy}
        onChange={event => setIncludeEmpty(event.currentTarget.checked)} />
      <span>{translate("events.exportFactsIncludeEmpty")}</span>
    </label>
    <AttendanceColumns checked={attendanceColumns} onChange={setAttendanceColumns} busy={busy} />
    <button className="button button-secondary marked-facts-export" type="button" disabled={busy || selected.length > 100} onClick={download}>
      {busy ? "…" : label} · CSV ({selected.length})
    </button>
    {selected.length > 100 ? <small>{limit}</small> :
      <MarkedCountReview key={selected.map(e => e.id).join(",")} events={selected} departmentId={departmentId} openEvent={openEvent} editCounts={editCounts} editing={editing} />}
    {error && <span role="alert">{error}</span>}
  </>;
}

function MonthDownload({ departmentId, period, calendarIds = [], imported = false, attendance = false }: {
  departmentId: string; period: string; calendarIds?: string[]; imported?: boolean; attendance?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    try {
      const [year, month] = period.split("-").map(Number);
      const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      await downloadEventFacts(departmentId, period + "-01", end, calendarIds, imported, false, attendance, undefined, attendance);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not export event facts.");
    } finally { setBusy(false); }
  }
  return <>
    <button type="button" className="button button-secondary" disabled={busy} onClick={download}
      aria-label={(imported ? "ChurchTools CSV " : attendance ? "Attendance CSV " : "CSV ") + period}>{busy ? "..." : "CSV"}</button>
    {error && <span role="alert">{error}</span>}
  </>;
}

function ExportEventFacts({ departmentId, eventDate, churchToolsAvailable, calendars }: { calendars: { id: string; name: string }[]; departmentId: string; eventDate: string; churchToolsAvailable: boolean }) {
  const [from, setFrom] = useState(eventDate.slice(0, 7) + "-01");
  const [to, setTo] = useState(eventDate.slice(0, 10));
  const [calendarIds, setCalendarIds] = useState<string[]>([]);
  useEffect(() => setCalendarIds([]), [departmentId]);
  const [exportSource, setExportSource] = useState("local");
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [attendanceColumns, setAttendanceColumns] = useState(false);
  const exportChurchTools = churchToolsAvailable && exportSource === "churchtools";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await downloadEventFacts(departmentId, from, to, calendarIds, exportChurchTools, includeCancelled, includeEmpty, undefined, attendanceColumns);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not export event facts.");
    } finally { setBusy(false); }
  }

  return <form className="event-details-section" onSubmit={download} aria-label="Export event facts">
    <h3>Export event facts</h3>
    <div className="form-row">
      <label>From<input type="date" required value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} /></label>
      <label>To<input type="date" required value={to} min={from || undefined} onChange={event => setTo(event.target.value)} /></label>
    </div>
    {churchToolsAvailable && <label>Values<select value={exportSource} onChange={event => setExportSource(event.currentTarget.value)}>
      <option value="local">Smart-Church recorded facts</option>
      <option value="churchtools">Imported ChurchTools facts</option>
    </select></label>}
    {exportChurchTools && <label className="event-registration-toggle"><input type="checkbox" checked={includeCancelled} onChange={event => setIncludeCancelled(event.currentTarget.checked)} /><span>Include cancelled events</span></label>}
    {!exportChurchTools && <label className="event-registration-toggle"><input type="checkbox" checked={includeEmpty}
      onChange={event => setIncludeEmpty(event.currentTarget.checked)} /><span>{translate("events.exportFactsIncludeEmpty")}</span></label>}
    {!exportChurchTools && <AttendanceColumns checked={attendanceColumns} onChange={setAttendanceColumns} busy={busy} />}
    {!exportChurchTools && <FactCalendars calendars={calendars} calendarIds={calendarIds} setCalendarIds={setCalendarIds} busy={busy} />}
    <button className="button button-secondary" type="submit" disabled={busy || !from || !to || from > to}>
      {busy ? "Exporting…" : "Download CSV"}
    </button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
export function ServiceEventFactsPanel({ departmentId, csrfToken, eventId, eventDate, attendance, draftState }: {
  draftState?: EventDraftRef;
  attendance?: Pick<import("@smart-church/contracts").ServiceEvent, "attendanceRecordedAt" | "attendanceAdults" | "attendanceChildren">;
  departmentId: string; csrfToken: string; eventId: string; eventDate: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [definitions, setDefinitions] = useState<ServiceEventFactDefinition[]>([]);
  const [definitionError, setDefinitionError] = useState("");
  const [entryRevision, setEntryRevision] = useState(0);
  const [retryFacts, retryDefinitions, retrySummary] = {
    en: ["Retry loading facts", "Retry loading custom fields", "Retry monthly comparison"],
    de: ["Fakten erneut laden", "Eigene Felder erneut laden", "Monatsvergleich erneut laden"],
    fr: ["Recharger les données", "Recharger les champs personnalisés", "Recharger la comparaison mensuelle"],
    it: ["Ricarica i dati", "Ricarica i campi personalizzati", "Ricarica il confronto mensile"],
  }[getActiveLanguage()];
  const [definitionRevision, setDefinitionRevision] = useState(0);
  const [custom, setCustom] = useState<Record<string, string | null>>({});
  const [entry, setEntry] = useState<SavedFacts>();
  const [conflict, setConflict] = useState<SavedFacts>();
  const [importedFacts, setImportedFacts] = useState<ChurchToolsFact[] | null>(null);
  const [draft, setDraft] = useState(() => toDraft({}));
  const [saving, setSaving] = useState(false);
  const savedDraft = toDraft(entry?.facts ?? {});
  const dirty = Boolean(entry) && (
    (Object.keys(savedDraft) as (keyof Draft)[]).some(key => savedDraft[key] !== draft[key]) ||
    Object.entries(custom).some(([id, value]) => value !== (entry?.facts.custom?.[id] ?? null))
  );
  // Native details hides the form. Keep its state and revision intact during an edit.
  const keepDraft = dirty || Boolean(conflict) || saving;
  const open = expanded || keepDraft;
  useEventDraft(draftState, keepDraft, saving);
  useEffect(() => {
    if (!open) {
      setEntry(undefined);
      setStatus("");
    }
  }, [open]);
  const [calendars, setCalendars] = useState<{ id: string; name: string }[]>([]);
  const [calendarIds, setCalendarIds] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setCalendars([]);
    setCalendarIds(current => current.length ? [] : current);
    void fetch("/api/modules/church-calendar/calendars", { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ id: string; name: string }[]> : [])
      .then(rows => { if (!controller.signal.aborted && Array.isArray(rows)) setCalendars(rows); })
      .catch(() => {});
    return () => controller.abort();
  }, [departmentId, open]);

  const [period, setPeriod] = useState(eventDate.slice(0, 7));
  const [summary, setSummary] = useState<ServiceEventFactsPeriod[]>();
  const [summaryError, setSummaryError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const [revision, setRevision] = useState(0);
  const endpoint = "/api/events/" + eventId + "/recorded-facts";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(definitionsPath, { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(readJson<{ definitions: ServiceEventFactDefinition[] }>).then((value) => {
        if (!Array.isArray(value?.definitions) || value.definitions.some(field => !field || typeof field.id !== "string"))
          throw new Error("Event fact definitions are unavailable.");
        if (!controller.signal.aborted) { setDefinitions(value.definitions); setDefinitionError(""); }
      }).catch((failure: Error) => { if (!controller.signal.aborted) setDefinitionError(failure.message); });
    return () => controller.abort();
  }, [departmentId, open, definitionRevision]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(`/api/modules/sync/churchtools/events/${eventId}/imported-facts`, { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ facts: ChurchToolsFact[] }> : undefined)
      .then((value) => { if (!controller.signal.aborted) setImportedFacts(Array.isArray(value?.facts) ? value.facts : null); })
      .catch(() => { if (!controller.signal.aborted) setImportedFacts(null); });
    return () => controller.abort();
  }, [departmentId, eventId, open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(endpoint, { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(readSavedFacts).then((value) => {
        if (!controller.signal.aborted) { setEntry(value); setConflict(undefined); setDraft(toDraft(value.facts)); setCustom({}); setError(""); }
      }).catch((failure: Error) => { if (!controller.signal.aborted) { setEntry(undefined); setError(failure.message); } });
    return () => controller.abort();
  }, [departmentId, endpoint, eventId, open, entryRevision]);

  useEffect(() => {
    setSummary(undefined);
    setSummaryError("");
    if (!open || !period) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ period });
    if (calendarIds.length) query.set("calendarIds", calendarIds.join(","));
    void fetch("/api/events/recorded-facts-summary?" + query,
      { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(readJson<{ periods: ServiceEventFactsPeriod[] }>).then((value) => {
        if (!Array.isArray(value?.periods) || value.periods.some(row =>
          !row || typeof row.period !== "string" || !Array.isArray(row.collections) ||
          row.collections.some(item => !item || typeof item.currency !== "string") ||
          (row.custom != null && (!Array.isArray(row.custom) || row.custom.some(item =>
            !item || typeof item !== "object" || (!("total" in item) && !Array.isArray(item.counts)))))))
          throw new Error("Event facts summary is unavailable.");
        if (!controller.signal.aborted) setSummary(value.periods);
      }).catch((failure: Error) => { if (!controller.signal.aborted) setSummaryError(failure.message); });
    return () => controller.abort();
  }, [departmentId, open, period, revision, calendarIds]);

  const adults = attendance?.attendanceAdults;
  const children = attendance?.attendanceChildren;
  const total = attendance?.attendanceRecordedAt && adults != null && children != null ? adults + children : null;
  const [attendanceCaption, recordedLabel] = {
    en: ["Monthly attendance compared with last year", "Events counted"],
    de: ["Monatliche Anwesenheit im Vorjahresvergleich", "Erfasste Anlässe"],
    fr: ["Présences mensuelles par rapport à l’année précédente", "Événements comptabilisés"],
    it: ["Presenze mensili rispetto all’anno precedente", "Eventi conteggiati"],
  }[getActiveLanguage()];
  const [attendanceLabel, adultLabel, childLabel, copyLabel] = {
    en: ["Recorded attendance", "adults", "children", "Use attendance total as visitors"],
    de: ["Erfasste Anwesenheit", "Erwachsene", "Kinder", "Gesamtzahl als Besucher übernehmen"],
    fr: ["Présences enregistrées", "adultes", "enfants", "Utiliser le total comme nombre de visiteurs"],
    it: ["Presenze registrate", "adulti", "bambini", "Usa il totale come numero di visitatori"],
  }[getActiveLanguage()];
  const activeBuiltIns = entry?.builtInFactKeys ?? serviceEventBuiltInFactKeys;
  const activeCustom = definitions.filter(field => !field.archivedAt && (entry?.factDefinitionIds == null || entry.factDefinitionIds.includes(field.id)));
  const hiddenCustom = definitions.filter(field => entry?.facts.custom?.[field.id] !== undefined && !activeCustom.includes(field));
  const hiddenBuiltIns = serviceEventBuiltInFactKeys.filter(key => !activeBuiltIns.includes(key) && entry?.facts[key] !== undefined);
  const canRecordFacts = activeBuiltIns.length > 0 || activeCustom.length > 0;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!entry?.editable || saving || conflict || !canRecordFacts) return;
    setStatus(""); setError(""); setSaving(true);
    const facts: ServiceEventFacts = {
      ...(activeBuiltIns.includes("visitors") && draft.visitors ? { visitors: Number(draft.visitors) } : {}),
      ...(activeBuiltIns.includes("firstTimeVisitors") && draft.firstTimeVisitors ? { firstTimeVisitors: Number(draft.firstTimeVisitors) } : {}),
      ...(activeBuiltIns.includes("collection") && draft.amount && draft.currency ? { collection: { amount: draft.amount.trim(), currency: draft.currency.trim().toUpperCase() } } : {}),
    };
    try {
      const response = await fetch(endpoint, { method: "PUT", headers: {
        "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken,
      }, body: JSON.stringify({ ...facts, custom, expectedRevision: entry.revision }) });
      if (response.status === 409) {
        const result = await response.json();
        if (result.code !== "facts_changed" || !result.current?.revision) throw new Error(result.error || "Event facts changed.");
        setConflict(validateSavedFacts(result.current));
        return;
      }
      const value = await readSavedFacts(response);
      setEntry(value);
      setDraft(toDraft(value.facts));
      setCustom({});
      setStatus("Event facts saved.");
      setRevision((version) => version + 1);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save event facts."); }
    finally { setSaving(false); }
  }

  const current = summary?.find(row => row.period === period);
  const prior = summary?.find(row => row.period === previousYearMonth(period));
  const currencies = new Set(summary?.flatMap(row => row.collections.map(item => item.currency)));
  const changeLabel = changeLabels[getActiveLanguage()];
  const customRows = definitions.flatMap(field => {
    const values = new Map<string | null, Map<string, string>>();
    for (const month of summary ?? []) {
      const fact = month.custom?.find(item => item.id === field.id);
      if (!fact) continue;
      const entries = "total" in fact ? [{ value: null, count: fact.total }] : fact.counts;
      for (const { value, count } of entries) {
        const months = values.get(value) ?? new Map<string, string>();
        months.set(month.period, count);
        values.set(value, months);
      }
    }
    return Array.from(values, ([option, months]) => ({ field, option, months }));
  });

  return <details id="event-detail-facts" className="event-details-section directory-card" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Recorded event facts{keepDraft && <span className="facts-draft-status"> · {
      (saving ? {en:"Saving…",de:"Speichern…",fr:"Enregistrement…",it:"Salvataggio…"}
        : conflict ? {en:"Review changes",de:"Änderungen prüfen",fr:"Vérifier les modifications",it:"Verifica modifiche"}
        : {en:"Unsaved changes",de:"Ungespeicherte Änderungen",fr:"Modifications non enregistrées",it:"Modifiche non salvate"})[getActiveLanguage()]
    }</span>}</summary>
    {open && <>
      <p>Enter visitor counts and collections recorded at the event. Collection figures are for event reporting.</p>
      {importedFacts && importedFacts.length > 0 && <section className="event-details-section">
        <h3>Facts imported from ChurchTools</h3>
        <dl className="event-details-grid">{importedFacts.map(({ id, label, value, unit }) => <div key={id}>
          <dt>{label}</dt><dd>{value}{unit ? ` ${unit}` : ""}</dd>
        </div>)}</dl>
      </section>}
      {entry?.importedEvent && <p>These facts are saved in Smart-Church for this event.</p>}
      {entry ? canRecordFacts ? <form onChange={() => setStatus("")} onSubmit={(event) => void save(event)}>
        {conflict && <FactConflict previous={entry} latest={conflict} draft={draft} custom={custom} definitions={definitions}
          resolve={(updated, changes) => {
            setEntry(conflict);
            setDraft(updated);
            setCustom(changes);
            setConflict(undefined);
            setStatus("Review the values and save when ready.");
          }} />}
        <fieldset disabled={!entry.editable || saving || Boolean(conflict)}>
          {total !== null && activeBuiltIns.includes("visitors") && <div className="event-facts-attendance">
            <p>{attendanceLabel} · {total} ({adults} {adultLabel}, {children} {childLabel})</p>
            {entry.editable && draft.visitors === "" && total <= 1_000_000 &&
              <button type="button" className="button button-secondary" onClick={() => setDraft({ ...draft, visitors: String(total) })}>{copyLabel}</button>}
          </div>}
          {(activeBuiltIns.includes("visitors") || activeBuiltIns.includes("firstTimeVisitors")) && <div className="form-row">
            {activeBuiltIns.includes("visitors") && <label>{builtInEventFactLabel("visitors")}<input type="number" min={0} max={1_000_000} step={1} value={draft.visitors} onChange={(event) => setDraft({ ...draft, visitors: event.target.value })} /></label>}
            {activeBuiltIns.includes("firstTimeVisitors") && <label>{builtInEventFactLabel("firstTimeVisitors")}<input type="number" min={0} max={1_000_000} step={1} value={draft.firstTimeVisitors} onChange={(event) => setDraft({ ...draft, firstTimeVisitors: event.target.value })} /></label>}
          </div>}
          {activeBuiltIns.includes("collection") && <div className="form-row">
            <label>Collection amount<input inputMode="decimal" pattern={"(?:0|[1-9][0-9]{0,8})(?:\\.[0-9]{1,3})?"} required={!!draft.currency} maxLength={13} value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /></label>
            <label>Collection currency<input pattern="[A-Za-z]{3}" placeholder="CHF" maxLength={3} required={!!draft.amount} value={draft.currency} onChange={(event) => setDraft({ ...draft, currency: event.target.value })} /></label>
          </div>}
          {activeCustom.map((field) => {
            const value = Object.hasOwn(custom, field.id) ? custom[field.id] ?? "" : entry.facts.custom?.[field.id] ?? "";
            const label = field.unit ? field.label + " (" + field.unit + ")" : field.label;
            return <label key={field.id}>{label}{field.kind === "number"
              ? <input inputMode="decimal" pattern={numberPattern} maxLength={14} value={value}
                onChange={(event) => setCustom({ ...custom, [field.id]: event.target.value || null })} />
              : <select value={value} onChange={(event) => setCustom({ ...custom, [field.id]: event.target.value || null })}>
                <option value="">No value</option>{field.options.map((option) => <option key={option}>{option}</option>)}
              </select>}
            </label>;
          })}
        </fieldset>
        {entry.editable ? <button type="submit" className="button button-secondary" disabled={saving || Boolean(conflict)}>{saving ? "Saving…" : "Save facts"}</button>
          : <p>Recorded facts are read-only for cancelled events.</p>}
      </form> : <p>{translate("events.factNoneSelected")}</p> : !error && <p role="status">Loading event facts…</p>}
      {entry && (hiddenBuiltIns.length > 0 || hiddenCustom.length > 0) && <section className="event-details-section">
        <h3>{translate("events.factHistoricalValues")}</h3>
        <dl className="event-details-grid">
          {hiddenBuiltIns.map(key => <div key={key}><dt>{builtInEventFactLabel(key)}</dt>
            <dd>{key === "collection" ? entry.facts.collection?.amount + " " + entry.facts.collection?.currency : entry.facts[key]}</dd></div>)}
          {hiddenCustom.map(field => <div key={field.id}>
            <dt>{field.label}</dt><dd>{entry.facts.custom?.[field.id]} {field.unit}</dd>
          </div>)}
        </dl>
      </section>}
      {definitionError && <div role="alert">{definitionError} <button type="button" className="button button-secondary"
        data-retry="definitions" onClick={() => { setDefinitionError(""); setDefinitionRevision(value => value + 1); }}>{retryDefinitions}</button></div>}
      <ManageFactDefinitions departmentId={departmentId} csrfToken={csrfToken} definitions={definitions} onChanged={(field) => {
        const prior = definitions.find(definition => definition.id === field.id);
        setDefinitions(current => prior ? current.map(item => item.id === field.id ? field : item) : [...current, field]);
        setDefinitionRevision(current => current + 1);
        setCustom(current => {
          const pending = current[field.id];
          if (pending === undefined || (!field.archivedAt && field.kind === prior?.kind && field.unit === prior.unit
            && (pending === null || field.kind === "number" || field.options.includes(pending)))) return current;
          const next = { ...current };
          delete next[field.id];
          return next;
        });
      }} />
      {status && <p role="status">{status}</p>}
      {error && <div role="alert">{error} {!entry && <button type="button" className="button button-secondary"
        data-retry="facts" onClick={() => { setError(""); setEntryRevision(value => value + 1); }}>{retryFacts}</button>}</div>}
      <label>Compare month<input type="month" min="1910-01" max="2999-12" value={period} onChange={(event) => setPeriod(event.target.value)} /></label>
      <FactCalendars calendars={calendars} calendarIds={calendarIds} setCalendarIds={setCalendarIds} />
      {summaryError && <div role="alert">{summaryError} <button type="button" className="button button-secondary"
        data-retry="summary" onClick={() => setRevision(value => value + 1)}>{retrySummary}</button></div>}
      {period && summary && <div className="event-facts-scroll" tabIndex={0}><table className="event-facts-summary"><caption>Recorded facts compared with the same month last year</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Visitors</th><th scope="col">First-time visitors</th><th scope="col">Collection</th></tr></thead>
        <tbody>{summary.map((row) => <tr key={row.period}><th scope="row">{row.period} <MonthDownload departmentId={departmentId} period={row.period} calendarIds={calendarIds} /></th><td>{row.visitors ?? "—"}</td><td>{row.firstTimeVisitors ?? "—"}</td>
          <td>{row.collections.length > 0 ? row.collections.map(({ amount, currency }) => currency + " " + amount).join(" · ") : "—"}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">{changeLabel}</th>
          <td>{factChange(current?.visitors, prior?.visitors)}</td>
          <td>{factChange(current?.firstTimeVisitors, prior?.firstTimeVisitors)}</td>
          <td>{[...currencies].map(currency => {
            const amount = (month?: ServiceEventFactsPeriod) => month?.collections.find(item => item.currency === currency)?.amount;
            return currency + " " + factChange(amount(current), amount(prior));
          }).join(" · ") || "—"}</td>
        </tr></tfoot>
      </table></div>}
      {period && summary?.some(row => row.attendance?.events) && <div className="event-facts-scroll" tabIndex={0}><table className="event-facts-summary attendance-comparison">
        <caption>{attendanceCaption}</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">{recordedLabel}</th><th scope="col">{adultLabel}</th>
          <th scope="col">{childLabel}</th><th scope="col">{attendanceLabel}</th></tr></thead>
        <tbody>{summary.map(({ period: month, attendance: counts }) => <tr key={month}>
          <th scope="row">{month} <MonthDownload departmentId={departmentId} period={month} calendarIds={calendarIds} attendance /></th>
          <td>{counts ? counts.recorded + " / " + counts.events : "—"}</td>
          <td>{counts?.adults ?? "—"}</td><td>{counts?.children ?? "—"}</td><td>{counts?.total ?? "—"}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>{changeLabel}</th>
          {(["adults", "children", "total"] as const).map(key =>
            <td key={key}>{factChange(current?.attendance?.[key], prior?.attendance?.[key])}</td>)}
        </tr></tfoot>
      </table></div>}
      {period && summary && customRows.length > 0 && <div className="event-facts-scroll" tabIndex={0}><table className="event-facts-summary">
        <caption>Custom recorded facts by month</caption>
        <thead><tr><th scope="col">Fact</th>{summary.map((row) => <th key={row.period} scope="col">{row.period}</th>)}<th scope="col">{changeLabel}</th></tr></thead>
        <tbody>{customRows.map(({ field, option, months }) => <tr key={JSON.stringify([field.id, option])}>
          <th scope="row">{field.label}{option !== null && " · " + option}{field.unit ? " (" + field.unit + ")" : ""}{field.archivedAt ? " (archived)" : ""}</th>
          {summary.map(row => <td key={row.period}>{months.get(row.period) ?? "—"}</td>)}
          <td>{factChange(months.get(period), months.get(previousYearMonth(period)))}</td>
        </tr>)}</tbody>
      </table></div>}
      {period && calendarIds.length > 0 && importedFacts !== null && <p>Clear the calendar filter to compare imported ChurchTools facts.</p>}
      {period && !calendarIds.length && importedFacts !== null && <ImportedEventFactsComparison key={`${departmentId}:${period}`} departmentId={departmentId} period={period}
        monthAction={month => <MonthDownload departmentId={departmentId} period={month} imported />} />}
    </>}
    {open && <ExportEventFacts calendars={calendars} departmentId={departmentId} eventDate={eventDate} churchToolsAvailable={importedFacts !== null} />}
  </details>;
}
