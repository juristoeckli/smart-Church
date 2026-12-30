import { useState } from "react";
import { planningPeriods, planningPeriodLabels } from "./EventDateRangeControls";
import { schedulePeriod } from "./event-date-range";
import { getActiveLanguage } from "./i18n";
import { isChurchToolsRosterFilter, type ChurchToolsRosterFilter, rosterReadiness, type RosterReadiness, teamStaffingFilters, type TeamStaffingFilter } from "./staffing-directory";

const periods = ["fixed", "week", "month", "nextMonth", ...planningPeriods] as const;
type Period = typeof periods[number];
const periodLabels = {
  en: ["Save dates as", "Fixed dates", "This week", "This month", "Next month"],
  de: ["Zeitraum speichern als", "Feste Daten", "Diese Woche", "Dieser Monat", "Nächster Monat"],
  fr: ["Enregistrer la période", "Dates fixes", "Cette semaine", "Ce mois", "Mois prochain"],
  it: ["Salva periodo come", "Date fisse", "Questa settimana", "Questo mese", "Mese prossimo"],
};
export type StaffingPreset = {
  relative?: Period;
  period: "upcoming" | "all" | "past" | "range";
  from: string; to: string; category: string; role: string; responsible: string;
  status: string; staffing: "all" | "mine" | "requested" | "myConfirmed" | "myAssigned" | "myDeclined" | "claimable" | ChurchToolsRosterFilter | TeamStaffingFilter | RosterReadiness;
  showHidden: boolean;
  onlyWithVacancies?: boolean;
};
type Saved = StaffingPreset & { name: string };

const labels = {
  en: ["Saved staffing filters", "Filter name", "Save", "Apply", "Delete", "This filter is unavailable. Check the dates, role, person or view.", "Could not save filters on this device.", "Saved on this device. Search, calendar filters and marked events stay unchanged."],
  de: ["Gespeicherte Dienstfilter", "Filtername", "Speichern", "Anwenden", "Löschen", "Filter nicht verfügbar. Prüfe Datum, Dienst, Person oder Ansicht.", "Speichern auf diesem Gerät fehlgeschlagen.", "Auf diesem Gerät gespeichert. Suche, Kalenderfilter und markierte Termine bleiben unverändert."],
  fr: ["Filtres de service enregistrés", "Nom du filtre", "Enregistrer", "Appliquer", "Supprimer", "Filtre indisponible. Vérifiez les dates, le rôle, la personne ou la vue.", "Enregistrement impossible sur cet appareil.", "Sur cet appareil. La recherche, les filtres de calendrier et les événements cochés restent inchangés."],
  it: ["Filtri di servizio salvati", "Nome filtro", "Salva", "Applica", "Elimina", "Filtro non disponibile. Controlla date, ruolo, persona o vista.", "Salvataggio su questo dispositivo non riuscito.", "Su questo dispositivo. Ricerca, filtri calendario ed eventi selezionati restano invariati."],
};

function valid(row: Saved) {
  const date = (value: string) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value);
  return row && typeof row.name === "string" && row.name.trim().length > 0 && row.name.length <= 60
    && [row.from, row.to, row.category, row.role, row.responsible, row.staffing].every(value => typeof value === "string")
    && ["upcoming", "all", "past", "range"].includes(row.period) && ["", "scheduled", "cancelled"].includes(row.status)
    && date(row.from) && date(row.to) && (!row.from || !row.to || row.to >= row.from)
    && (isChurchToolsRosterFilter(row.staffing) || ["all", "mine", "requested", "myConfirmed", "myAssigned", "myDeclined", "claimable", ...Object.keys(teamStaffingFilters), ...rosterReadiness].includes(row.staffing))
    && (row.relative === undefined || periods.includes(row.relative))
    && (row.onlyWithVacancies === undefined || typeof row.onlyWithVacancies === "boolean")
    && typeof row.showHidden === "boolean";
}

function read(key: string): Saved[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(rows) ? rows.filter(valid) : [];
  } catch { return []; }
}

export function StaffingFilterPresets({ storageKey, current, available, apply, today }: {
  storageKey: string; today: string; current: StaffingPreset;
  available: (row: StaffingPreset) => boolean; apply: (row: StaffingPreset) => void;
}) {
  const [heading, nameLabel, save, use, remove, unavailable, failed, hint] = labels[getActiveLanguage()];
  const [rows, setRows] = useState(() => read(storageKey));
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [periodLabel, ...options] = [...periodLabels[getActiveLanguage()], ...planningPeriodLabels()];
  const [relative, setRelative] = useState<Period>("fixed");
  const draft = { ...current, name: name.trim(), relative: current.period === "range" ? relative : "fixed" as const };
  const resolve = (row: Saved) => row.period === "range" && row.relative && row.relative !== "fixed"
    ? { ...row, ...schedulePeriod(today, row.relative) } : row;
  function persist(next: Saved[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setRows(next);
      setError("");
      setName("");
      setRelative("fixed");
    } catch { setError(failed); }
  }
  return <details className="event-staffing-presets">
    <summary>{heading} ({rows.length})</summary>
    <small>{hint}</small>
    <form className="form-actions" onSubmit={event => {
      event.preventDefault();
      if (valid(draft) && !rows.some(row => row.name === draft.name)) persist([...rows, draft]);
    }}>
      {current.period === "range" && <label>{periodLabel}
        <select value={relative} onChange={event => setRelative(event.target.value as Period)}>
          {periods.map((key, index) => <option key={key} value={key}>{options[index]}</option>)}
        </select>
      </label>}
      <label>{nameLabel}<input maxLength={60} required value={name} onChange={e => setName(e.target.value)} /></label>
      <button className="button button-secondary" disabled={!valid(draft) || rows.some(row => row.name === draft.name)}>{save}</button>
    </form>
    {rows.map(row => <div className="form-actions" key={row.name}>
      <strong data-no-translate>{row.name}</strong>
      {row.period === "range" && <small>{options[periods.indexOf(row.relative ?? "fixed")]} · {resolve(row).from || "…"} – {resolve(row).to || "…"}</small>}
      <button type="button" className="button button-secondary" onClick={() => {
        if (!available(row)) return setError(unavailable);
        setError("");
        setRelative(row.relative ?? "fixed");
        apply(resolve(row));
      }}>{use}</button>
      <button type="button" className="button button-quiet" onClick={() => persist(rows.filter(entry => entry !== row))}>{remove}</button>
    </div>)}
    {error && <p role="alert">{error}</p>}
  </details>;
}
