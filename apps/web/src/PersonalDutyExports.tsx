import { useEffect, useState } from "react";
import { getActiveLanguage, translate } from "./i18n";
import { downloadAgendaView, downloadAgendaViewPdf, printAgendaView } from "./print-agenda-view";

const labels = {
  en: ["Item", "Notes", "Include visible team notes", "Print my duties", "Allow pop-ups to print.", "Could not generate PDF."],
  de: ["Programmpunkt", "Notizen", "Sichtbare Teamnotizen einschließen", "Meine Einsätze drucken", "Pop-ups zum Drucken erlauben.", "PDF konnte nicht erstellt werden."],
  fr: ["Élément", "Notes", "Inclure les notes d’équipe visibles", "Imprimer mes interventions", "Autorisez les fenêtres contextuelles.", "Création du PDF impossible."],
  it: ["Elemento", "Note", "Includi note del team visibili", "Stampa i miei interventi", "Consenti i popup per stampare.", "Impossibile creare il PDF."],
};

type DutyRow = { time: string; duration?: number | string; title: string; responsibility: string; notes: string; teamNotes: string[] };
type ScheduleRow = { duration?: number | string; eventId: string; index: number; notes?: string; date: string; time: string; event: string; roles: string; title: string };

export function PersonalDutyExports({ title, context, team, rows = [], schedule, roster, setList, printAction }: {
  title: string;
  context: string;
  team?: string;
  rows?: DutyRow[];
  schedule?: ScheduleRow[];
  roster?: { headings: string[]; rows: string[][] };
  setList?: boolean;
  printAction?: string;
}) {
  const [include, setInclude] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [item, notes, includeLabel, printLabel, blocked, failed] = labels[getActiveLanguage()];
  const printSongs = {
    en: "Print set list", de: "Liedliste drucken", fr: "Imprimer la liste des chants", it: "Stampa elenco dei canti"
  }[getActiveLanguage()];
  const [includedSchedule, setIncludedSchedule] = useState<string>();
  const scheduleKey = schedule?.some(row => row.notes)
    ? JSON.stringify(schedule.map(({ eventId, index, date, time, duration, title, roles, notes }) => [eventId, index, date, time, duration, title, roles, notes]))
    : undefined;
  useEffect(() => setIncludedSchedule(undefined), [scheduleKey]);
  const withCueNotes = Boolean(scheduleKey && includedSchedule === scheduleKey);
  const cueLabel = {
    en: "Include cue notes in exports", de: "Ablaufnotizen exportieren",
    fr: "Inclure les notes du déroulement dans les exports", it: "Includi le note della scaletta nelle esportazioni"
  }[getActiveLanguage()];
  const hasNotes = rows.some(row => row.teamNotes.length);
  const withTeam = include && hasNotes;
  const subtitle = [context, withTeam && team].filter(Boolean).join(" · ");
  function table() {
    const output = document.createElement("table");
    const header = output.createTHead().insertRow();
    const roles = { en: "Roles", de: "Dienste", fr: "Rôles", it: "Ruoli" }[getActiveLanguage()];
    const headings = roster ? roster.headings : schedule ? [translate("events.date"), translate("events.time"), translate("events.gathering"), roles, item, translate("events.durationInMinutes"), ...(withCueNotes ? [notes] : [])]
      : [translate("events.time"), translate("events.durationInMinutes"), item, ...(setList ? (withTeam ? [notes] : []) : [translate("events.responsiblePeople"), notes])];
    for (const label of headings) {
      const cell = document.createElement("th");
      cell.textContent = label;
      header.append(cell);
    }
    const body = output.createTBody();
    if (roster) {
      for (const values of roster.rows) {
        const line = body.insertRow();
        for (const value of values) line.insertCell().textContent = value;
      }
      return output;
    }
    if (schedule) {
      for (const row of schedule) {
        const line = body.insertRow();
        for (const value of [row.date, row.time, row.event, row.roles, row.title, String(row.duration ?? ""), ...(withCueNotes ? [row.notes ?? ""] : [])]) line.insertCell().textContent = value;
      }
      return output;
    }
    for (const row of rows) {
      const line = body.insertRow();
      const details = [row.notes, ...(withTeam ? row.teamNotes : [])].filter(Boolean).join("\n");
      for (const value of [row.time, row.duration, row.title, ...(setList ? (withTeam ? [details] : []) : [row.responsibility, details])])
        line.insertCell().textContent = String(value ?? "");
    }
    return output;
  }
  async function pdf() {
    setWorking(true);
    setError("");
    try { await downloadAgendaViewPdf(table(), title, subtitle, roster ? title : schedule ? item : notes); }
    catch { setError(failed); }
    finally { setWorking(false); }
  }
  return <div className="form-actions">
    {scheduleKey && <label><input type="checkbox" className="include-cue-notes" checked={withCueNotes}
      onChange={e => setIncludedSchedule(e.target.checked ? scheduleKey : undefined)} />{cueLabel}</label>}
    {hasNotes && <label><input type="checkbox" checked={include} onChange={e => setInclude(e.target.checked)} />{includeLabel}</label>}
    <button className="button button-secondary" type="button" onClick={() => setError(printAgendaView(table(), title, subtitle) ? "" : blocked)}>{printAction ?? (setList ? printSongs : printLabel)}</button>
    <button className="button button-secondary" type="button" onClick={() => downloadAgendaView(table(), [title, subtitle].join("-"))}>CSV</button>
    <button className="button button-secondary" type="button" disabled={working} onClick={pdf}>PDF</button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
