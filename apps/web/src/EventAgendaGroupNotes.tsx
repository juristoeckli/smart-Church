import { useEventDraft, type EventDraftRef } from "./use-event-draft";
import { servicePlanCsvRows, teamPlanTables, type CsvRunSheet, type TeamNoteColumn } from "./service-plan-print";
import { downloadServiceCsv } from "./service-exports";
import { AgendaTeamPicker, AgendaTeamPreference, unavailableTeam } from "./AgendaTeamPreference";
import { teamSelection, noteChoices, viewLabels, type NoteView } from "./agenda-note-view";
import { downloadAgendaView, downloadAgendaViewPdf, printAgendaView } from "./print-agenda-view";
import type { CueStaffingIssue } from "./RunSheetStaffing";
import { roleKey } from "./service-plan-responsibility-ui";
import { subscribeAgendaNotes } from "./realtime";
import { Fragment, useImperativeHandle, useLayoutEffect, type Ref, useRef, useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { getActiveLanguage, translate } from "./i18n";
import { eventSearchTerms } from "./staffing-directory";
import { ArrowDown, ArrowUp, Pencil, Plus, X } from "lucide-react";

type Column = { key: string; label: string };
type ItemNote = { itemId: string; category: string; categoryKey?: string; note: string };
type NotesPayload = { notes: ItemNote[]; importedNotes?: ItemNote[]; canManage: boolean; error?: string;
  columns: Column[]; columnOptions: Column[]; columnSelection: string[] | null; ownerId: string };
type TeamSheet = CsvRunSheet & { id: string; owner: string };

export function TeamRunSheetCsv({ departmentId, scope, sheets }: {
  departmentId: string; scope: string; sheets: () => TeamSheet[];
}) {
  const [progress, setProgress] = useState("");
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const [choices, setChoices] = useState<Map<string, { label: string; count: number }>>();
  const [selected, setSelected] = useState<string[]>([]);
  const [choose, save, cancel, empty] = {
    en: ["Choose team notes by number of services. General notes and names remain in both formats.", "Download selected columns", "Cancel", "No visible team notes."],
    de: ["Teamnotizen nach Anzahl Anlässe wählen. Allgemeine Notizen und Namen bleiben in beiden Formaten.", "Gewählte Spalten herunterladen", "Abbrechen", "Keine sichtbaren Teamnotizen."],
    fr: ["Choisissez les notes par nombre de services. Les deux formats conservent les notes générales et les noms.", "Télécharger les colonnes choisies", "Annuler", "Aucune note d’équipe visible."],
    it: ["Scegli le note per numero di servizi. Entrambi i formati mantengono le note generali e i nomi.", "Scarica le colonne selezionate", "Annulla", "Nessuna nota di gruppo visibile."],
  }[getActiveLanguage()];
  useLayoutEffect(() => {
    setProgress("");
    setFailed(false);
    setChoices(undefined);
    setSelected([]);
    return () => { pending.current?.abort(); pending.current = null; };
  }, [scope, departmentId]);
  const [label, failure] = {
    en: ["Marked run sheets with visible team notes", "Could not verify every run sheet. Reload events and try again."],
    de: ["Markierte Ablaufpläne mit sichtbaren Teamnotizen", "Nicht alle Ablaufpläne konnten geprüft werden. Anlässe neu laden und erneut versuchen."],
    fr: ["Déroulés sélectionnés avec les notes visibles des équipes", "Impossible de vérifier chaque déroulé. Rechargez les événements et réessayez."],
    it: ["Scalette selezionate con note visibili dei gruppi", "Impossibile verificare tutte le scalette. Ricarica gli eventi e riprova."],
  }[getActiveLanguage()];
  async function download(pdf = false) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setFailed(false);
    try {
      const plans = sheets();
      const teams: Map<string, TeamNoteColumn>[] = [];
      for (const plan of plans) {
        setProgress((teams.length + 1) + "/" + plans.length);
        const response = await fetch("/api/events/" + encodeURIComponent(plan.id) + "/agenda-group-notes", {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const data = await response.json() as NotesPayload;
        if (controller.signal.aborted) return;
        if (data.ownerId !== plan.owner || !Array.isArray(data.columns) || !Array.isArray(data.notes)) throw Error();
        const allowed = new Set(plan.plan.flatMap(item =>
          !item.songRestricted && !item.isSectionHeading && item.agendaItemId ? [item.agendaItemId] : []));
        const columns = new Map<string, TeamNoteColumn>();
        const labels = new Map(data.columns.map(column => [column.key, column.label]));
        function append(id: string, label: string, item: ItemNote) {
          if (!allowed.has(item.itemId) || !item.note) return;
          const column = columns.get(id) ?? { label, notes: new Map<string, string[]>() };
          column.notes.set(item.itemId, [...(column.notes.get(item.itemId) ?? []), item.note]);
          columns.set(id, column);
        }
        for (const item of data.notes) {
          const key = item.categoryKey ?? item.category.toLowerCase();
          const name = labels.get(key);
          if (name) append("local:" + key, "Team · " + name, item);
        }
        for (const item of data.importedNotes ?? []) append("import:" + item.category, "ChurchTools · " + item.category, item);
        teams.push(columns);
      }
      const available = new Map<string, { label: string; count: number }>();
      for (const columns of teams) for (const [key, { label }] of columns) {
        const previous = available.get(key);
        if (previous && previous.label !== label) throw Error();
        available.set(key, { label, count: (previous?.count ?? 0) + 1 });
      }
      if (!choices) {
        setChoices(available);
        setSelected([]);
        return;
      }
      if (!selected.length || selected.some(key => !available.has(key) ||
          available.get(key)?.label !== choices.get(key)?.label || available.get(key)?.count !== choices.get(key)?.count)) {
        setChoices(available);
        setSelected([]);
        throw Error();
      }
      const filtered = teams.map(columns => new Map([...columns].filter(([key]) => selected.includes(key))));
      if (!plans.length) return;
      const filename = "team-run-sheets-" + plans[0].eventDate;
      if (pdf) {
        const { downloadServiceTablePdf } = await import("./service-table-pdf");
        if (controller.signal.aborted) return;
        await downloadServiceTablePdf(teamPlanTables(plans, filtered), filename, controller.signal);
        if (controller.signal.aborted) return;
      } else downloadServiceCsv(filename + ".csv", servicePlanCsvRows(plans, filtered));
      setChoices(undefined);
      setSelected([]);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (pending.current === controller) { pending.current = null; setProgress(""); }
    }
  }
  return <>
    {!choices ? <button type="button" className="button button-secondary team-run-sheet-csv" disabled={!!progress}
      onClick={() => void download()}>{label} CSV / PDF {progress}</button> :
      <fieldset className="team-run-sheet-columns" disabled={!!progress}>
        <legend>{choices.size ? choose : empty}</legend>
        {[...choices].map(([key, option]) => <label key={key}>
          <input type="checkbox" checked={selected.includes(key)} onChange={event => {
            const checked = event.currentTarget.checked;
            setSelected(current => checked ? [...current, key] : current.filter(id => id !== key));
          }} /><span data-no-translate>{option.label} ({option.count})</span>
        </label>)}
        {!!choices.size && <button type="button" className="button button-secondary" disabled={!selected.length}
          onClick={() => void download()}>{save} CSV ({selected.length})</button>}
        {!!choices.size && <button type="button" className="button button-secondary team-run-sheet-pdf" disabled={!selected.length}
          onClick={() => void download(true)}>{save} PDF ({selected.length})</button>}
        {progress && <span role="status">{progress}</span>}
      </fieldset>}
    {(choices || progress) && <button type="button" className="button button-secondary" onClick={() => {
      pending.current?.abort();
      pending.current = null;
      setChoices(undefined);
      setSelected([]);
      setProgress("");
      setFailed(false);
    }}>{cancel}</button>}
    {failed && <span role="alert">{failure}</span>}
  </>;
}

type AgendaRow = {
  timing?: "before-service" | "service";
  searchDetails?: string; restricted?: boolean; song?: boolean;
  staffingIssues?: CueStaffingIssue[]; people?: { id: string; name: string }[]; mine?: boolean; roles?: string[]; itemId?: string; section?: string; isHeading?: boolean; time: string; duration: string;
  title: string; item: ReactNode; responsibility: ReactNode };
type Edit = { sameTeam?: boolean; itemId: string; key: string; baseNote: string | null; value: string; review?: boolean };

const downloadLabels = {
  en: "Export my view (CSV)", de: "Meine Ansicht exportieren (CSV)",
  fr: "Exporter ma vue (CSV)", it: "Esporta la mia vista (CSV)"
};

const printLabels = {
  en: ["Print my view", "Allow pop-ups to print this view."],
  de: ["Meine Ansicht drucken", "Zum Drucken Pop-ups zulassen."],
  fr: ["Imprimer ma vue", "Autorisez les fenêtres contextuelles pour imprimer cette vue."],
  it: ["Stampa la mia vista", "Consenti le finestre popup per stampare questa vista."],
};

const maximumColumns = 20;
const noteKey = (id: string, key: string) => id + ":" + key;

export type AgendaNavigator = { show: (index: number, trigger: HTMLButtonElement | undefined, origin?: "staffing" | "song" | "link" | "timing") => void };

export function EventAgendaGroupNotes({ draftState, reminders, navigatorRef, eventId, departmentId, csrfToken, rows, t, title, context, noteView }: {
  reminders?: { positions: readonly { name: string; contactId?: string }[]; eligible: Set<number>; prepare: (slots: Set<number>) => void };
  draftState?: EventDraftRef;
  navigatorRef?: Ref<AgendaNavigator>;
  noteView: NoteView;
  title: string; context: string;
  eventId: string; departmentId: string; csrfToken: string;
  rows: AgendaRow[]; t: (message: string) => string;
}) {
  const table = useRef<HTMLTableElement>(null);
  const [pdfState, setPdfState] = useState<"idle" | "working" | "failed">("idle");
  const [pdfLabel, pdfFailure, pdfNotes] = {
    en: ["Download my view (PDF)", "Could not create the PDF. Please retry.", "Team notes"],
    de: ["Meine Ansicht herunterladen (PDF)", "PDF konnte nicht erstellt werden. Bitte erneut versuchen.", "Teamnotizen"],
    fr: ["Télécharger ma vue (PDF)", "Création du PDF impossible. Réessayez.", "Notes des équipes"],
    it: ["Scarica la mia vista (PDF)", "Impossibile creare il PDF. Riprova.", "Note dei gruppi"],
  }[getActiveLanguage()];
  const [blocked, setBlocked] = useState(false);
  const [print, warning] = printLabels[getActiveLanguage()];
  const { focus, setFocus } = noteView;
  const [notesOnly, setNotesOnly] = useState<"with" | "without" | "partial" | "complete" | "">("");
  const withoutNotes = {
    en: "Only items without visible team notes", de: "Nur Punkte ohne sichtbare Teamnotizen",
    fr: "Uniquement les éléments sans notes d’équipe visibles", it: "Solo voci senza note di squadra visibili",
  }[getActiveLanguage()];
  const [query, setQuery] = useState("");
  const terms = eventSearchTerms(query);
  const [searchLabel, filteredLabel] = {
    en: ["Search run sheet and visible team notes", "Search results"],
    de: ["Ablauf und sichtbare Teamnotizen durchsuchen", "Suchergebnisse"],
    fr: ["Rechercher dans le déroulé et les notes visibles", "Résultats de recherche"],
    it: ["Cerca nella scaletta e nelle note visibili", "Risultati della ricerca"],
  }[getActiveLanguage()];
  const [assignment, setAssignment] = useState("");
  const [phase, setPhase] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [songsOnly, setSongsOnly] = useState(false);
  const songsLabel = { en: "Song items only", de: "Nur Lieder", fr: "Chants uniquement", it: "Solo brani" }[getActiveLanguage()];
  const [jump, setJump] = useState<{ index: number; trigger: HTMLButtonElement | undefined; origin: "staffing" | "song" | "link" | "timing"; restore?: { phase: string; sectionFilter: string; query: string; songsOnly: boolean; notesOnly: typeof notesOnly; assignment: string } }>();
  useLayoutEffect(() => {
    if (!jump) return;
    const row = table.current?.querySelector<HTMLTableRowElement>(`tr[data-cue-index="${jump.index}"]`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
  }, [jump]);
  function returnToSource() {
    if (jump?.restore) {
      setQuery(jump.restore.query);
      setNotesOnly(jump.restore.notesOnly);
      setAssignment(jump.restore.assignment);
      setSectionFilter(jump.restore.sectionFilter);
      setPhase(jump.restore.phase);
      setSongsOnly(jump.restore.songsOnly);
    }
    setJump(undefined);
    const target = jump?.trigger;
    if (target?.isConnected) {
      const list = target.closest("details");
      if (list) list.open = true;
      target.focus();
    } else if (jump?.origin === "link") document.getElementById("event-detail-agenda")?.focus();
    else document.querySelector<HTMLElement>(jump?.origin === "staffing" ? "#event-detail-roles" : "#event-detail-songs summary")?.focus();
  }
  const [view, all, withNotes, empty] = viewLabels[getActiveLanguage()];
  const [payload, setPayload] = useState<NotesPayload>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draftColumns, setDraftColumns] = useState<string[]>([]);
  const [addColumn, setAddColumn] = useState("");
  const [edit, setEdit] = useState<Edit>();
  const path = "/api/events/" + encodeURIComponent(eventId) + "/agenda-group-notes";
  const [reviewColumns, setReviewColumns] = useState(false);
  const [pendingNotes, setPendingNotes] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => subscribeAgendaNotes(departmentId, [eventId, payload?.ownerId], () => {
    setPendingNotes(true);
  }), [departmentId, eventId, payload?.ownerId]);
  const load = useCallback(async (signal?: AbortSignal, conflict?: { owner: string; draft: string[] }) => {
    setPendingNotes(false);
    setLoading(true);
    setError("");
    try {
      const response = await fetch(path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
      if (!signal?.aborted && (response.status === 403 || response.status === 401)) {
        setPayload(undefined);
        setDraftColumns([]);
        setReviewColumns(false);
        setEdit(undefined);
      }
      const result = await response.json() as NotesPayload;
      if (!response.ok || !Array.isArray(result.notes)) {
        throw new Error(result.error ?? "Could not load run-sheet notes.");
      }
      if (signal?.aborted) return;
      const legacyColumns = () => [...new Map(result.notes.map(note => {
        const key = note.categoryKey ?? note.category.toLowerCase();
        return [key, { key, label: note.category }] as const;
      })).values()];
      const next = Array.isArray(result.columns) ? result : { ...result, columns: legacyColumns(),
        columnOptions: [], canManage: false, columnSelection: null, ownerId: eventId };
      setPayload(next);
      const current = (next.columnSelection ?? next.columns.map(column => column.key)).slice(0, maximumColumns);
      const keep = conflict && next.canManage && next.ownerId === conflict.owner
        && JSON.stringify(current) !== JSON.stringify(conflict.draft);
      setReviewColumns(Boolean(keep));
      setDraftColumns(keep ? conflict.draft : current);
      if (conflict && next.ownerId !== conflict.owner) setError("The run sheet changed. Reload and try again.");
      setAddColumn("");
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "Could not load run-sheet notes.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [departmentId, eventId, path]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, revision]);

  const notes = new Map((payload?.notes ?? []).map(note => [noteKey(note.itemId, note.categoryKey ?? note.category.toLowerCase()), note.note]));
  const importedColumns = [...new Set((payload?.importedNotes ?? []).map(note => note.category))].sort((left, right) => left.localeCompare(right));
  const importedCells = new Map<string, string[]>();
  for (const note of payload?.importedNotes ?? []) {
    const key = noteKey(note.itemId, note.category);
    const previous = importedCells.get(key);
    if (previous) previous.push(note.note);
    else importedCells.set(key, [note.note]);
  }
  const columns = payload?.columns ?? [];
  const options = payload?.columnOptions ?? [];
  const labels = new Map(options.map(column => [column.key, column.label]));
  const unavailableColumns = draftColumns.filter(key => !labels.has(key));
  const choices = options.filter(option => !draftColumns.includes(option.key));
  const saved = (payload?.columnSelection ?? columns.map(column => column.key)).slice(0, maximumColumns);
  const draftChanged = saved.length !== draftColumns.length || saved.some((key, index) => draftColumns[index] !== key);
  useEffect(() => {
    if (!draftChanged) setReviewColumns(false);
  }, [draftChanged]);
  const working = busy || loading;
  const noteChanged = Boolean(edit && (edit.review || edit.value.trim() !== (edit.baseNote ?? "")));
  useEventDraft(draftState, busy || draftChanged || noteChanged, busy);
  useEffect(() => {
    if (edit && !rows.some(row => row.itemId === edit.itemId && !row.isHeading && !row.restricted)) {
      setEdit(undefined);
      setError("This run-sheet item is unavailable.");
    }
  }, [edit, rows]);
  useEffect(() => {
    if (pendingNotes && !working && !edit && !draftChanged) {
      setPendingNotes(false);
      setRevision(value => value + 1);
    }
  }, [pendingNotes, working, edit, draftChanged]);
  const managingColumns = working || Boolean(edit);
  const canManage = payload?.canManage === true;
  const choicesForView = noteChoices(columns, importedColumns);
  const selection = teamSelection(choicesForView, focus);
  const missing = selection.missing;
  const selected = focus;
  const local = columns.filter(column => selection.includes("local:" + column.key));
  const imported = importedColumns.filter(label => selection.includes("import:" + label));
  const span = 4 + local.length + imported.length;
  const [responsibility, allItems, mine, none] = {
    en: ["Responsibility", "All items", "My assignments", "No matching run-sheet items."],
    de: ["Verantwortung", "Alle Punkte", "Meine Dienste", "Keine passenden Ablaufpunkte."],
    fr: ["Responsabilité", "Tous les éléments", "Mes affectations", "Aucun élément correspondant."],
    it: ["Responsabilità", "Tutti gli elementi", "I miei incarichi", "Nessun elemento corrispondente."],
  }[getActiveLanguage()];
  const assignments = new Map<string, string>();
  if (rows.some(row => row.mine)) assignments.set("mine", mine);
  for (const row of rows) for (const role of row.roles ?? []) {
    const key = "role:" + roleKey(role);
    if (!assignments.has(key)) assignments.set(key, role);
  }
  const issueLabels = {
    missing: ({ en: "No matching position", de: "Keine passende Position", fr: "Aucun poste correspondant", it: "Nessuna posizione corrispondente" })[getActiveLanguage()],
    unfilled: translate("events.unassigned"), declined: translate("events.declined"), awaiting: translate("events.awaitingResponse"),
  };
  const issueOptions = new Map<string, string>();
  const affected = rows.filter(row => row.staffingIssues?.length).length;
  if (affected) {
    const label = { en: "All staffing issues", de: "Alle offenen Dienstfragen",
      fr: "Tous les problèmes d’affectation", it: "Tutti i problemi di assegnazione" }[getActiveLanguage()];
    issueOptions.set("issue:all", label + " (" + affected + ")");
  }
  const teamKey = (team: string) => "issue:team:" + roleKey(team);
  const teamStatusKey = (team: string, kind: string) => "issue:status:" + kind + ":" + roleKey(team);
  const teams = new Map<string, { name: string; count: number; statuses: Map<CueStaffingIssue["kind"], number> }>();
  for (const row of rows) {
    const seen = new Set<string>();
    for (const issue of row.staffingIssues ?? []) {
      if (!issue.team) continue;
      const key = teamKey(issue.team);
      const team = teams.get(key) ?? { name: issue.team, count: 0, statuses: new Map<CueStaffingIssue["kind"], number>() };
      if (!seen.has(key)) team.count++;
      seen.add(key);
      const status = teamStatusKey(issue.team, issue.kind);
      if (!seen.has(status)) team.statuses.set(issue.kind, (team.statuses.get(issue.kind) ?? 0) + 1);
      seen.add(status);
      teams.set(key, team);
    }
  }
  const matchesIssue = (issue: CueStaffingIssue) => assignment === "issue:all" || assignment === "issue:" + issue.kind
    || Boolean(issue.team && (assignment === teamKey(issue.team) || assignment === teamStatusKey(issue.team, issue.kind)));
  for (const [kind, label] of Object.entries(issueLabels)) {
    const count = rows.filter(row => row.staffingIssues?.some(issue => issue.kind === kind)).length;
    if (count) issueOptions.set("issue:" + kind, label + " (" + count + ")");
  }
  const teamOptions = new Map<string, string>();
  for (const [key, team] of teams) {
    teamOptions.set(key, team.name + " (" + team.count + ")");
    if (team.statuses.size > 1) for (const [kind, count] of team.statuses) {
      teamOptions.set(teamStatusKey(team.name, kind), team.name + " · " + issueLabels[kind] + " (" + count + ")");
    }
  }
  for (const [key, label] of teamOptions) issueOptions.set(key, label);
  const people = new Map<string, { name: string; cues: number[] }>();
  rows.forEach((row, index) => {
    for (const person of row.people ?? []) {
      const key = "person:" + person.id;
      const existing = people.get(key);
      if (existing) existing.cues.push(index);
      else people.set(key, { name: person.name, cues: [index] });
    }
  });
  const personOptions = new Map<string, string>();
  const byName = new Map<string, number>();
  for (const { name } of people.values()) byName.set(name, (byName.get(name) ?? 0) + 1);
  for (const [key, { name, cues }] of [...people].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
    const first = rows[cues[0]];
    personOptions.set(key, byName.get(name) === 1 ? name
      : [name, first.time, first.title, "#" + cues.map(i => i + 1).join(", #")].filter(Boolean).join(" · "));
  }
  const [partialLabel, fillLabel] = {
    en: ["Some teams missing notes", "Add first missing local note"],
    de: ["Notizen einzelner Teams fehlen", "Erste fehlende lokale Notiz ergänzen"],
    fr: ["Notes manquantes pour certaines équipes", "Ajouter la première note locale manquante"],
    it: ["Note mancanti per alcune squadre", "Aggiungi la prima nota locale mancante"],
  }[getActiveLanguage()];
  const completeLabel = {
    en: "Notes for every selected team", de: "Notizen für alle ausgewählten Teams",
    fr: "Notes pour toutes les équipes sélectionnées", it: "Note per tutte le squadre selezionate"
  }[getActiveLanguage()];
  const teamCount = local.length + imported.length;
  const gapsToFill: { itemId: string; key: string }[] = [];
  const [advance, setAdvance] = useState<{owner: string; path: string; department: string; team?: string}>();
  const filterNotes = Boolean(notesOnly) && choicesForView.length > 0;
  const [sectionLabel, allSections, introductory] = {
    en: ["Run-sheet section", "All sections", "Before first section"],
    de: ["Ablaufabschnitt", "Alle Abschnitte", "Vor dem ersten Abschnitt"],
    fr: ["Section du déroulé", "Toutes les sections", "Avant la première section"],
    it: ["Sezione della scaletta", "Tutte le sezioni", "Prima della prima sezione"]
  }[getActiveLanguage()];
  const phases = new Map([["before-service", t("Before service")], ["service", t("Service")]]);
  const splitTiming = [...phases.keys()].every(key => rows.some(row => row.timing === key && !row.restricted && !row.isHeading));
  const sections = new Map<string, string>();
  let currentSection = "intro";
  const sectionKeys = rows.map((row, index) => {
    if (index && row.timing !== rows[index - 1].timing) currentSection = "intro:" + index;
    if (row.isHeading || row.section) {
      const name = row.isHeading ? row.title : row.section;
      currentSection = !row.restricted && name ? JSON.stringify([index, row.itemId, name]) : "";
      if (currentSection && (!phase || phase === row.timing)) sections.set(currentSection, "#" + (index + 1) + " · " + name);
    } else if (currentSection.startsWith("intro") && !row.restricted && (!phase || phase === row.timing)) {
      const label = row.timing && splitTiming ? phases.get(row.timing) + " · " + introductory : introductory;
      sections.set(currentSection, label);
    }
    return currentSection;
  });
  const filtered = Boolean(phase || sectionFilter) || songsOnly || filterNotes || Boolean(assignment) || terms.length > 0;
  const scope = [selection.label || all, phases.get(phase), sections.get(sectionFilter), songsOnly && songsLabel, assignments.get(assignment) ?? personOptions.get(assignment) ?? issueOptions.get(assignment), filterNotes && (notesOnly === "complete" ? completeLabel : notesOnly === "partial" ? partialLabel : notesOnly === "with" ? withNotes : withoutNotes), terms.length > 0 && filteredLabel].filter(Boolean).join(" · ");
  const visible = new Set<number>();
  const pendingSlots = new Set<number>();
  const sectionTitles = new Map<number, string>();
  let sectionName = "";
  let heading: number | undefined;
  let section: string | undefined;
  if (filtered) for (const [index, row] of rows.entries()) {
    if (index && row.timing !== rows[index - 1].timing) {
      heading = undefined;
      section = undefined;
      sectionName = "";
    }
    if (phase && (row.timing !== phase || row.restricted)) continue;
    if (row.isHeading) {
      sectionName = row.restricted ? "" : row.title;
      heading = index;
      section = undefined;
      continue;
    }
    // Older plans attach the section label to the first item, which may be filtered out.
    if (row.section) {
      sectionName = section = row.restricted ? "" : row.section;
      heading = undefined;
    }
    if (sectionFilter && (sectionKeys[index] !== sectionFilter || row.restricted)) continue;
    if (terms.length) {
      if (row.restricted) continue;
      const text = eventSearchTerms([sectionName, row.title, row.time, row.duration, row.searchDetails, ...(row.roles ?? []),
        ...(row.people ?? []).map(person => person.name),
        ...local.map(column => row.itemId && notes.get(noteKey(row.itemId, column.key))),
        ...imported.flatMap(label => row.itemId ? importedCells.get(noteKey(row.itemId, label)) ?? [] : []),
      ].filter(Boolean).join(" ")).join(" ");
      if (!terms.every(term => /^#\d+$/.test(term) ? term === "#" + (index + 1) : text.includes(term))) continue;
    }
    const id = row.itemId;
    if (songsOnly && (!row.song || row.restricted)) continue;
    if (assignment === "mine" && !row.mine) continue;
    if (assignment.startsWith("issue:") && !row.staffingIssues?.some(matchesIssue)) continue;
    if (assignment.startsWith("person:") && !row.people?.some(person => "person:" + person.id === assignment)) continue;
    if (assignment.startsWith("role:") && !row.roles?.some(role => "role:" + roleKey(role) === assignment)) continue;
    if (filterNotes) {
      if (!id || row.restricted || (!local.length && !imported.length)) continue;
      const emptyLocal = local.filter(column => !notes.get(noteKey(id, column.key))?.trim());
      const gaps = emptyLocal.length + imported.filter(label =>
        !importedCells.get(noteKey(id, label))?.some(value => value.trim())).length;
      if (notesOnly === "complete" && gaps !== 0) continue;
      if (notesOnly === "partial" && (gaps === 0 || gaps === teamCount)) continue;
      if (notesOnly === "with" && gaps === teamCount) continue;
      if (notesOnly === "without" && gaps !== teamCount) continue;
    }
    if (heading !== undefined) visible.add(heading);
    if (section) sectionTitles.set(index, section);
    visible.add(index);
    heading = undefined;
    section = undefined;
  }

  if (reminders && assignment !== "mine") {
    for (const [index, row] of rows.entries()) {
      if (row.isHeading || row.restricted || (filtered && !visible.has(index))) continue;
      for (const issue of row.staffingIssues ?? []) {
        if (assignment.startsWith("issue:") && !matchesIssue(issue)) continue;
        for (const slot of issue.pendingIndexes ?? []) {
          const position = reminders.positions[slot];
          if (!position || !reminders.eligible.has(slot)) continue;
          if (assignment.startsWith("role:") && assignment !== "role:" + roleKey(position.name)) continue;
          if (assignment.startsWith("person:") && assignment !== "person:" + position.contactId) continue;
          pendingSlots.add(slot);
        }
      }
    }
  }

  const checklist: {row: AgendaRow; index: number; localKey?: string; team: string; source: "Smart-Church" | "ChurchTools"}[] = [];
  const importedGaps = new Map<string, number>();
  let eligibleRows = 0;
  for (const [index, row] of rows.entries()) {
    const id = row.itemId;
    if (!id || row.restricted || row.isHeading || (filtered && !visible.has(index))) continue;
    eligibleRows++;
    for (const {key, label} of local) {
      if (notes.has(noteKey(id, key))) continue;
      gapsToFill.push({itemId: id, key});
      checklist.push({row, index, localKey: key, team: label, source: "Smart-Church"});
    }
    for (const label of imported) {
      if (!importedCells.get(noteKey(id, label))?.some(value => value.trim())) {
        importedGaps.set(label, (importedGaps.get(label) ?? 0) + 1);
        checklist.push({row, index, team: label, source: "ChurchTools"});
      }
    }
  }
  const firstGap = advance?.team ? gapsToFill.find(gap => gap.key === advance.team) : gapsToFill[0];
  const anotherGap = edit && gapsToFill.some(gap => (!edit.sameTeam || edit.key === gap.key) && (gap.itemId !== edit.itemId || gap.key !== edit.key));
  useEffect(() => {
    if (!advance || working) return;
    setAdvance(undefined);
    if (firstGap && !edit && !missing && !error && !draftChanged && canManage &&
        advance.owner === payload?.ownerId && advance.path === path && advance.department === departmentId) {
      setEdit({ ...firstGap, sameTeam: Boolean(advance.team), baseNote: null, value: "" });
    }
  }, [advance, working, firstGap, edit, missing, error, draftChanged, canManage, payload, path, departmentId]);

  async function save(url: string, body: Record<string, unknown>, nextGap = false) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, { method: "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(body) });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string; currentNote?: unknown };
        if (response.status === 403 || response.status === 401) {
          setPayload(undefined);
          setDraftColumns([]);
          setReviewColumns(false);
          setEdit(undefined);
          setError(failure.error ?? "Run-sheet access changed. Reload the run sheet.");
          return;
        }
        if (response.status === 409 && url === path + "/columns" && payload && draftChanged) {
          await load(undefined, { owner: payload.ownerId, draft: draftColumns });
          return;
        }
        const latest = failure.currentNote;
        if (response.status === 409 && edit && (latest === null || typeof latest === "string")) {
          setEdit({ ...edit, baseNote: latest, review: true });
          return;
        }
        throw new Error(failure.error ?? "Could not save the run sheet.");
      }
      setEdit(undefined);
      await load();
      if (nextGap && payload) setAdvance({owner: payload.ownerId, path, department: departmentId, team: edit?.sameTeam ? edit.key : undefined});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the run sheet.");
    } finally {
      setBusy(false);
    }
  }

  function saveColumns(next: string[] | null) {
    if (!payload?.canManage || working || edit) return;
    void save(path + "/columns", { columns: next, expectedColumns: payload.columnSelection, expectedOwnerId: payload.ownerId });
  }

  function reorder(index: number, step: number) {
    const next = [...draftColumns];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    setDraftColumns(next);
  }

  function writeNote(note: string, nextGap = false) {
    if (!payload?.canManage || !edit || edit.review || working) return;
    void save(path + "/" + encodeURIComponent(edit.itemId), {
      category: edit.key, note, expectedNote: edit.baseNote, expectedOwnerId: payload.ownerId,
    }, nextGap);
  }

  function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (edit) writeNote(edit.value);
  }

  useImperativeHandle(navigatorRef, () => ({
    show(index, trigger, origin = "song") {
      if (!rows[index] || rows[index].isHeading) return;
      const hidden = filtered && !visible.has(index);
      setJump({ index, trigger, origin, restore: jump?.restore ?? (hidden ? { query, notesOnly, assignment, songsOnly, sectionFilter, phase } : undefined) });
      if (hidden) {
        setQuery("");
        setNotesOnly("");
        setAssignment("");
        setSectionFilter("");
        setPhase("");
        setSongsOnly(false);
      }
    },
  }));
  return <>
    {loading && <p role="status">{t("Loading run-sheet notes…")}</p>}
    {pendingNotes && !working && (edit || draftChanged) && <p role="status" className="agenda-update-pending">{{
      en: "Team notes changed. Save or discard your draft to see the latest version.",
      de: "Teamnotizen wurden geändert. Speichere oder verwirf deinen Entwurf, um die aktuelle Version zu sehen.",
      fr: "Les notes d’équipe ont changé. Enregistrez ou abandonnez votre brouillon pour voir la dernière version.",
      it: "Le note del team sono cambiate. Salva o scarta la bozza per vedere la versione aggiornata."
    }[getActiveLanguage()]}</p>}
    {error && !edit && <p role="alert" className="event-agenda-notes-error">{t(error)} <button className="button button-secondary"
      type="button" disabled={working} onClick={() => { setEdit(undefined); void load(); }}>{t("Reload run sheet")}</button></p>}
    {canManage && (options.length > 0 || payload.columnSelection !== null || draftChanged) && <details className="event-agenda-column-settings">
      <summary>{t("Set run-sheet columns")}</summary>
      {payload.ownerId !== eventId && <p>{t("Column changes apply to every event using this shared run sheet.")}</p>}
      {reviewColumns && draftChanged && <div role="alert" className="agenda-column-conflict">
        <p>{{
          en: "The columns changed. Compare the saved order with your draft below before saving.",
          de: "Die Spalten wurden geändert. Vergleiche die gespeicherte Reihenfolge mit deinem Entwurf unten.",
          fr: "Les colonnes ont changé. Comparez l’ordre enregistré avec votre brouillon ci-dessous.",
          it: "Le colonne sono cambiate. Confronta l’ordine salvato con la bozza qui sotto."
        }[getActiveLanguage()]}</p>
        <p>{payload.columnSelection === null && t("Show columns with notes automatically")} {saved.map(key => labels.get(key) ?? key).join(" → ") || "—"}</p>
        <button type="button" className="button button-secondary" disabled={managingColumns}
          onClick={() => setReviewColumns(false)}>{t("Continue with my draft")}</button>
      </div>}
      {unavailableColumns.length > 0 && <div role="alert" className="agenda-unavailable-columns">
        <p>{{
          en: "Remove unavailable staffing categories before saving this order.",
          de: "Entferne nicht verfügbare Dienstkategorien, bevor du diese Reihenfolge speicherst.",
          fr: "Retirez les catégories indisponibles avant d’enregistrer cet ordre.",
          it: "Rimuovi le categorie non disponibili prima di salvare questo ordine."
        }[getActiveLanguage()]} {unavailableColumns.join(", ")}</p>
        <button type="button" className="button button-secondary" disabled={managingColumns}
          onClick={() => setDraftColumns(current => current.filter(key => labels.has(key)))}>{{
            en: "Remove unavailable columns", de: "Nicht verfügbare Spalten entfernen",
            fr: "Retirer les colonnes indisponibles", it: "Rimuovi le colonne non disponibili"
          }[getActiveLanguage()]}</button>
      </div>}
      {draftColumns.length > 0 && <ol className="event-agenda-column-order">{draftColumns.map((key, index) => {
        const label = labels.get(key) ?? key;
        return <li key={key}><span>{label}</span><div>
          <button type="button" className="icon-button" aria-label={t("Move column earlier") + " · " + label}
            disabled={managingColumns || index === 0} onClick={() => reorder(index, -1)}><ArrowUp size={14} /></button>
          <button type="button" className="icon-button" aria-label={t("Move column later") + " · " + label}
            disabled={managingColumns || index === draftColumns.length - 1} onClick={() => reorder(index, 1)}><ArrowDown size={14} /></button>
          <button type="button" className="icon-button" aria-label={t("Remove column") + " · " + label}
            disabled={managingColumns} onClick={() => setDraftColumns(current => current.filter(item => item !== key))}><X size={14} /></button>
        </div></li>;
      })}</ol>}
      {choices.length > 0 && draftColumns.length < maximumColumns && <div className="event-agenda-column-picker">
        <label>{t("Staffing category")}<select value={addColumn} disabled={managingColumns} onChange={change => setAddColumn(change.target.value)}>
          <option value="">{t("Choose a category")}</option>
          {choices.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <button className="button button-secondary" type="button" disabled={!addColumn || managingColumns}
          onClick={() => { setDraftColumns(current => [...current, addColumn]); setAddColumn(""); }}><Plus size={14} />{t("Add column")}</button>
      </div>}
      <div className="event-agenda-column-actions">
        <button className="button button-primary" type="button" disabled={managingColumns || !draftChanged || reviewColumns || unavailableColumns.length > 0}
          onClick={() => saveColumns(draftColumns)}>{t("Save columns")}</button>
        {draftChanged && <button className="button button-secondary" type="button" disabled={managingColumns}
          onClick={() => { setDraftColumns(saved); setReviewColumns(false); setAddColumn(""); }}>{t("Discard column changes")}</button>}
        {payload.columnSelection !== null && <button className="button button-secondary" type="button" disabled={managingColumns || (reviewColumns && draftChanged)}
          onClick={() => saveColumns(null)}>{t("Show columns with notes automatically")}</button>}
      </div>
    </details>}
    {missing && !loading && !error && !choicesForView.length && <p role="status">{unavailableTeam()}</p>}
    <div className="form-actions">
      <label>{searchLabel}
        <input type="search" value={query} disabled={managingColumns}
          onChange={event => { setJump(undefined); setQuery(event.target.value); }}
          onKeyDown={event => {
            if (event.key === "Enter") event.preventDefault();
            if (event.key === "Escape" && query) {
              event.stopPropagation();
              event.preventDefault();
              setJump(undefined);
              setQuery("");
            }
          }} />
      </label>
      {(songsOnly || rows.some(row => row.song && !row.restricted && !row.isHeading)) && <label>
        <input className="agenda-songs-only" type="checkbox" checked={songsOnly} disabled={managingColumns}
          onChange={event => { setJump(undefined); setSongsOnly(event.currentTarget.checked); }} />{songsLabel}
      </label>}
      {(assignments.size > 0 || personOptions.size > 0 || assignment) && <label>{responsibility}
        <select value={assignment} disabled={managingColumns} onChange={event => {
          setJump(undefined);
          setAssignment(event.target.value);
        }}>
          <option value="">{allItems}</option>
          {assignment && !assignments.has(assignment) && !personOptions.has(assignment) && !issueOptions.has(assignment) && <option value={assignment} disabled>{none}</option>}
          {Array.from(assignments, ([key, label]) => <option key={key} value={key} data-no-translate>{label}</option>)}
          {issueOptions.size > 0 && <optgroup label={translate("events.positions")}>
            {Array.from(issueOptions, ([key, label]) => !teamOptions.has(key) && <option key={key} value={key}>{label}</option>)}
          </optgroup>}
          {teams.size > 0 && <optgroup label={({
            en: "Staffing issues by team", de: "Offene Dienstfragen nach Team",
            fr: "Problèmes d’affectation par équipe", it: "Problemi di assegnazione per squadra",
          })[getActiveLanguage()]}>
            {Array.from(teamOptions.keys(), key => <option key={key} value={key} data-no-translate>{issueOptions.get(key)}</option>)}
          </optgroup>}
          {personOptions.size > 0 && <optgroup label={translate("events.responsiblePeople")}>
            {Array.from(personOptions, ([key, label]) => <option key={key} value={key} data-no-translate>{label}</option>)}
          </optgroup>}
        </select>
      </label>}
      {reminders && pendingSlots.size > 0 && <button className="button button-secondary" type="button"
        disabled={loading || managingColumns || draftChanged || missing || Boolean(error)}
        onClick={() => reminders.prepare(pendingSlots)}>
        {({ en: "Prepare reminders for visible duties", de: "Erinnerungen für sichtbare Dienste vorbereiten",
          fr: "Préparer les rappels pour les services visibles", it: "Prepara promemoria per i servizi visibili" })[getActiveLanguage()]} ({pendingSlots.size})
      </button>}
      {choicesForView.length > 0 && <>
      <label>{view}<select value={selected} disabled={managingColumns} onChange={event => setFocus(event.target.value)}>
        {missing && <option value={focus} disabled>{unavailableTeam()}</option>}
        {!missing && focus.startsWith("teams:") && <option value={focus} data-no-translate>{selection.label}</option>}
        <option value="">{all}</option>
        {choicesForView.map(choice => <option key={choice.id} value={choice.id} data-no-translate>{choice.label}</option>)}
      </select></label>
      <AgendaTeamPicker view={noteView} choices={choicesForView} disabled={managingColumns} />
      {!managingColumns && <AgendaTeamPreference view={noteView} missing={missing} />}
      <label><input type="checkbox" checked={notesOnly === "with"} disabled={managingColumns}
        onChange={event => { setJump(undefined); setNotesOnly(event.target.checked ? "with" : ""); }} />{withNotes}</label>
      {(teamCount > 1 || notesOnly === "complete") && <label><input type="checkbox" checked={notesOnly === "complete"}
        disabled={managingColumns} onChange={event => { setJump(undefined); setNotesOnly(event.target.checked ? "complete" : ""); }} />{completeLabel}</label>}
      {(teamCount > 1 || notesOnly === "partial") && <label><input type="checkbox" checked={notesOnly === "partial"}
        disabled={managingColumns || (teamCount < 2 && notesOnly !== "partial")}
        onChange={event => { setJump(undefined); setNotesOnly(event.target.checked ? "partial" : ""); }} />{partialLabel}</label>}
      {eligibleRows > 0 && !missing && !error && !loading && <details className="agenda-team-gaps">
        <summary>{{ en: "Missing notes by team", de: "Fehlende Notizen nach Team",
          fr: "Notes manquantes par équipe", it: "Note mancanti per squadra" }[getActiveLanguage()]}</summary>
        <ul>{local.map(({key, label}) => {
          const gaps = gapsToFill.filter(gap => gap.key === key);
          return <li key={key}>
            <bdi data-no-translate>{label}</bdi> · {gaps.length}/{eligibleRows}
            {canManage && gaps.length > 0 && <button type="button" className="button button-quiet"
              disabled={managingColumns || draftChanged} aria-label={fillLabel + " · " + label}
              onClick={() => setEdit({...gaps[0], sameTeam:true, baseNote:null, value:""})}>{t("Add category note")}</button>}
          </li>;
        })}
        {imported.map(label => <li key={"import:" + label}>
          <bdi data-no-translate>{label}</bdi> · ChurchTools · {importedGaps.get(label) ?? 0}/{eligibleRows}
        </li>)}</ul>
        {checklist.length > 0 && <details className="agenda-missing-cues">
          <summary>{{en: "Missing notes by cue", de: "Fehlende Notizen nach Ablaufpunkt",
            fr: "Notes manquantes par élément", it: "Note mancanti per elemento"}[getActiveLanguage()]} ({checklist.length})</summary>
          {checklist.map(({row, index, team, localKey, source}) =>
            <div key={JSON.stringify([index, source, localKey ?? team])}>
              <button type="button" className="button button-quiet" disabled={managingColumns || draftChanged}
                onClick={() => {
                  if (canManage && localKey && row.itemId) {
                    setJump(undefined);
                    setEdit({itemId: row.itemId, key: localKey, baseNote: null, value: ""});
                  } else {
                    const cue = table.current?.querySelector<HTMLTableRowElement>(`tr[data-cue-index="${index}"]`);
                    cue?.focus({preventScroll: true});
                    cue?.scrollIntoView({block: "center"});
                  }
                }}>
                <bdi data-no-translate>{["#" + (index + 1), row.time, row.title, team, source].filter(Boolean).join(" · ")}</bdi>
                {canManage && localKey && <> · {t("Add category note")}</>}
              </button>
            </div>)}
        </details>}
        {checklist.length > 0 && <button type="button" className="button button-secondary"
          disabled={managingColumns || draftChanged}
          onClick={() => downloadServiceCsv("missing-team-notes.csv", [
            [t("Event"), "#", t("Time"), t("Item"), t("Team"), t("Source")],
            ...checklist.map(({row, index, team, source}) => [title, index + 1, row.time, row.title, team, source])
          ])}>
          {{en: "Export missing notes (CSV)", de: "Fehlende Notizen exportieren (CSV)",
            fr: "Exporter les notes manquantes (CSV)", it: "Esporta note mancanti (CSV)"}[getActiveLanguage()]}
        </button>}
      </details>}
      {canManage && firstGap && <button type="button" className="button button-secondary"
        disabled={managingColumns || draftChanged || loading || missing || Boolean(error)}
        onClick={() => { if (firstGap) setEdit({ ...firstGap, baseNote: null, value: "" }); }}>{fillLabel}</button>}
      <label><input type="checkbox" checked={notesOnly === "without"} disabled={managingColumns}
        onChange={event => { setJump(undefined); setNotesOnly(event.target.checked ? "without" : ""); }} />{withoutNotes}</label>
      </>}
      {(phase || splitTiming) && <label>
        {{en:"Run-sheet phase", de:"Ablaufphase", fr:"Phase du déroulé", it:"Fase della scaletta"}[getActiveLanguage()]}
        <select className="agenda-phase-filter" value={phase} disabled={managingColumns}
          onChange={event => { setJump(undefined); setSectionFilter(""); setPhase(event.currentTarget.value); }}>
          <option value="">{allItems}</option>
          {Array.from(phases, ([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>}
      {(sectionFilter || sections.size > 1) && <label>{sectionLabel}
        <select className="agenda-section-filter" value={sectionFilter} disabled={managingColumns}
          onChange={event => { setJump(undefined); setSectionFilter(event.currentTarget.value); }}>
          <option value="">{allSections}</option>
          {sectionFilter && !sections.has(sectionFilter) && <option disabled value={sectionFilter}>{none}</option>}
          {Array.from(sections, ([key, label]) => <option key={key} value={key} data-no-translate>{label}</option>)}
        </select>
      </label>}
      <button className="button button-secondary" type="button"
        disabled={loading || managingColumns || draftChanged || missing || Boolean(error) || (filtered && !visible.size)}
        onClick={() => {
          if (table.current) setBlocked(!printAgendaView(table.current, title,
            [context, scope].filter(Boolean).join(" · ")));
        }}>{print}</button>
      <button className="button button-secondary" type="button"
        disabled={loading || managingColumns || draftChanged || missing || Boolean(error) || (filtered && !visible.size)}
        onClick={() => {
          if (table.current) downloadAgendaView(table.current, [title, context, scope].join("-"));
        }}>{downloadLabels[getActiveLanguage()]}</button>
      <button className="button button-secondary" type="button"
        disabled={pdfState === "working" || loading || managingColumns || draftChanged || missing || Boolean(error) || (filtered && !visible.size)}
        onClick={() => {
          if (!table.current) return;
          setPdfState("working");
          const subtitle = [context, scope]
            .filter(Boolean).join(" · ");
          void downloadAgendaViewPdf(table.current, title, subtitle, pdfNotes)
            .then(() => setPdfState("idle"), () => setPdfState("failed"));
        }}>{pdfLabel}{pdfState === "working" && "…"}</button>
      {pdfState === "failed" && <p role="alert">{pdfFailure}</p>}
      {blocked && <p role="alert">{warning}</p>}
    </div>
    {filtered && !visible.size && <p role="status">{assignment || terms.length ? none : empty}</p>}
    {jump && <button type="button" className="button button-secondary" onClick={returnToSource}>
      {jump.origin === "timing"
        ? ({ en: "Back to timing review", de: "Zurück zur Zeitprüfung", fr: "Retour aux horaires", it: "Torna agli orari" })[getActiveLanguage()]
        : jump.origin === "link"
        ? ({ en: "Back to run sheet", de: "Zurück zum Ablauf", fr: "Retour au déroulé", it: "Torna alla scaletta" })[getActiveLanguage()]
        : jump.origin === "staffing"
        ? ({ en: "Back to staffing", de: "Zurück zur Besetzung", fr: "Retour aux affectations", it: "Torna agli incarichi" })[getActiveLanguage()]
        : ({ en: "Back to song list", de: "Zurück zur Liedliste", fr: "Retour aux chants", it: "Torna ai brani" })[getActiveLanguage()]}
    </button>}
    <div className="event-agenda-table-scroll" tabIndex={0} role="region" aria-label={t("Run-sheet table")}>
      <table ref={table} className="event-agenda-table">
        <thead><tr>
          <th scope="col">{t("Time")}</th><th scope="col">{t("Duration")}</th><th scope="col">{t("Item")}</th><th scope="col">{t("Responsible")}</th>
          {local.map(column => <th key={column.key} scope="col" className="event-agenda-category-cell">{column.label}</th>)}
          {imported.map(label => <th key={"import:" + label} scope="col" className="event-agenda-category-cell">
            {label}<small>{t("Imported from ChurchTools")}</small>
          </th>)}
        </tr></thead>
        <tbody>{rows.map((row, index) => filtered && !visible.has(index) ? null : row.isHeading
          ? <tr className="event-agenda-table-section" key={row.itemId ?? index}>
              <th colSpan={span} scope="row">
                <span>{row.title}</span><span className="event-agenda-heading-duration">{row.duration}</span>
              </th>
            </tr>
          : <Fragment key={row.itemId ?? index}>
          {(filtered ? sectionTitles.has(index) : row.section) && <tr className="event-agenda-table-section"><th colSpan={span}>{filtered ? sectionTitles.get(index) : row.section}</th></tr>}
          <tr data-cue-index={index} tabIndex={-1} onKeyDown={event => {
            if (event.key === "Escape" && jump && event.target === event.currentTarget) {
              event.stopPropagation();
              returnToSource();
            }
          }}>
            <td>{row.time}</td><td>{row.duration}</td><th scope="row">{row.item}</th><td>{row.responsibility}
              {assignment.startsWith("issue:") && row.staffingIssues?.filter(matchesIssue)
                .map(({ kind, open, label, team }) => <small key={kind + ":" + label} data-no-translate>{issueLabels[kind]} · {open
                  ? <button type="button" className="staffing-person-link" onClick={e => open(e.currentTarget)}>{label}</button>
                  : label}{team && " · " + team}</small>)}
            </td>
            {local.map(({ key, label }) => {
              const itemId = row.restricted ? undefined : row.itemId;
              const note = itemId ? notes.get(noteKey(itemId, key)) : undefined;
              const active = edit?.itemId === itemId && edit?.key === key ? edit : undefined;
              const canReuse = active && !working && !active.review && !active.value && !active.baseNote;
              const cueSources = canReuse && itemId && !row.isHeading ? [
                ...local.filter(column => column.key !== key).map(column => ({
                  label: column.label + " · Smart-Church", text: notes.get(noteKey(itemId, column.key)) ?? "",
                })),
                ...imported.map(team => ({
                  label: team + " · ChurchTools", text: importedCells.get(noteKey(itemId, team))?.join("\n") ?? "",
                })),
              ].filter(source => source.text.trim() && source.text.length <= 4000) : [];
              const sources = canReuse
                ? rows.flatMap((source, sourceIndex) => {
                    if (!source.itemId || source.itemId === itemId || source.isHeading || source.restricted ||
                        (filtered && !visible.has(sourceIndex))) return [];
                    const text = notes.get(noteKey(source.itemId, key));
                    return text?.trim() && text.length <= 4000 ? [{ source, sourceIndex, text }] : [];
                  }) : [];
              const combined = active?.review && active.baseNote && active.value.trim() && active.value.trim() !== active.baseNote
                ? [active.baseNote, active.value].join("\n\n") : "";
              return <td key={key} className="event-agenda-category-cell">
                {active ? <form className="event-agenda-cell-editor" onSubmit={saveNote}>
                  {error && <p role="alert" className="event-agenda-notes-error">{t(error)} {{
                    en: "Your draft is still here. Try saving again or cancel to discard it.",
                    de: "Dein Entwurf ist noch da. Versuche erneut zu speichern oder verwirf ihn mit Abbrechen.",
                    fr: "Votre brouillon est conservé. Réessayez d’enregistrer ou annulez pour l’abandonner.",
                    it: "La bozza è ancora qui. Riprova a salvare o annulla per scartarla."
                  }[getActiveLanguage()]}</p>}
                  {active.review && <section role="alert">
                    <strong>{t("Another planner changed this note. Your draft is below.")}</strong>
                    <p style={{ whiteSpace: "pre-wrap" }}>{active.baseNote ?? t("The saved note was removed.")}</p>
                    <button type="button" className="button button-secondary"
                      onClick={() => setEdit({ ...active, review: false })}>{t("Continue with my draft")}</button>
                    {combined && combined.length <= 4000 && <button type="button" className="button button-secondary"
                      onClick={() => setEdit({ ...active, value: combined, review: false })}>
                      {{ en: "Combine both in draft", de: "Beide im Entwurf zusammenführen",
                        fr: "Réunir les deux dans le brouillon", it: "Combina entrambe nella bozza" }[getActiveLanguage()]}
                    </button>}
                  </section>}
                  {cueSources.length > 0 && <label>
                    {{en: "Copy a note from this cue into the draft for", de: "Notiz dieses Punkts in den Entwurf kopieren für",
                      fr: "Copier une note de cet élément dans le brouillon pour", it: "Copia una nota di questa voce nella bozza per"}[getActiveLanguage()]} <span data-no-translate>{label}</span>
                    <select className="agenda-cue-note-source" value="" onChange={change => {
                      const selected = cueSources[change.currentTarget.selectedIndex - 1];
                      if (!selected) return;
                      setEdit({ ...active, value: selected.text });
                      change.currentTarget.form?.querySelector("textarea")?.focus();
                    }}>
                      <option value="">—</option>
                      {cueSources.map((source, i) => <option key={i} value={i} data-no-translate>{source.label}</option>)}
                    </select>
                  </label>}
                  {sources.length > 0 && <label>
                    {{en: "Reuse a note from this team", de: "Notiz dieses Teams übernehmen",
                      fr: "Réutiliser une note de cette équipe", it: "Riutilizza una nota di questa squadra"}[getActiveLanguage()]}
                    <select className="agenda-note-source" value="" onChange={change => {
                      const selected = sources.find(item => String(item.sourceIndex) === change.currentTarget.value);
                      if (!selected) return;
                      const field = change.currentTarget.form?.querySelector("textarea");
                      setEdit({ ...active, value: selected.text });
                      field?.focus();
                    }}>
                      <option value="">—</option>
                      {sources.map(({ source, sourceIndex }) => <option key={sourceIndex} value={sourceIndex} data-no-translate>
                        #{sourceIndex + 1} · {source.time} · {source.title}
                      </option>)}
                    </select>
                  </label>}
                  <textarea autoFocus rows={3} maxLength={4000} disabled={working} value={active.value}
                    aria-label={t("Note") + " · " + row.title + " · " + label}
                    onChange={change => setEdit({ ...active, value: change.target.value })} />
                  <div><button className="button button-primary" type="submit" disabled={working || active.review || active.value.trim() === (active.baseNote ?? "")}>{t("Save note")}</button>
                    {anotherGap && !active.review && <button type="button" className="button button-secondary"
                      disabled={working || !active.value.trim() || active.value.trim() === active.baseNote}
                      onClick={() => writeNote(active.value, true)}>
                      {{ en: "Save and open next gap", de: "Speichern und nächste Lücke öffnen",
                        fr: "Enregistrer et ouvrir la prochaine case vide", it: "Salva e apri la prossima cella vuota" }[getActiveLanguage()]}
                    </button>}
                    {!active.review && active.baseNote !== null && <button className="button button-secondary" type="button" disabled={working}
                      onClick={() => writeNote("")}>{t("Remove note")}</button>}
                    <button className="button button-secondary" type="button" disabled={working} onClick={() => { setEdit(undefined); setError(""); if (active.review !== undefined) void load(); }}>{t("Cancel")}</button></div>
                </form> : <>
                  {note && <p>{note}</p>}
                  {canManage && itemId && <button className="icon-button event-agenda-note-edit" type="button" disabled={working || Boolean(edit) || draftChanged}
                    aria-label={t(note ? "Edit category note" : "Add category note") + " · " + row.title + " · " + label}
                    onClick={() => setEdit({ itemId, key, baseNote: note ?? null, value: note ?? "" })}>
                    {note ? <Pencil size={14} /> : <Plus size={14} />}
                  </button>}
                </>}
              </td>;
            })}
            {imported.map(label => <td key={"import:" + label} className="event-agenda-category-cell">
              {!row.restricted && row.itemId && importedCells.get(noteKey(row.itemId, label))?.map((note, noteIndex) => <p key={noteIndex}>{note}</p>)}
            </td>)}
          </tr>
        </Fragment>)}</tbody>
      </table>
    </div>
  </>;
}
