import type { ServiceEventKind } from "@smart-church/contracts";
import { getActiveLanguage, translate, type TranslationKey } from "./i18n";
import { schedulePeriod } from "./event-date-range";

const labels = {
  en: ["Attendance from", "Attendance through", "All types", "All locations", "This month", "Last month", "Year to date", "Reset attendance filters"],
  de: ["Teilnahme ab", "Teilnahme bis", "Alle Arten", "Alle Orte", "Dieser Monat", "Letzter Monat", "Seit Jahresbeginn", "Teilnahmefilter zurücksetzen"],
  fr: ["Présences du", "Au", "Tous les types", "Tous les lieux", "Ce mois", "Mois dernier", "Depuis janvier", "Réinitialiser les filtres de présence"],
  it: ["Presenze dal", "Al", "Tutti i tipi", "Tutti i luoghi", "Questo mese", "Mese scorso", "Da inizio anno", "Azzera filtri presenze"],
};

export const emptyAttendanceFilters = { from: "", to: "", kind: "", location: "" };

export function AttendanceFilters({ today, kinds, locations, filters, onChange }: {
  today: string;
  kinds: { value: ServiceEventKind; label: TranslationKey }[];
  locations: string[];
  filters: typeof emptyAttendanceFilters;
  onChange: (next: typeof emptyAttendanceFilters) => void;
}) {
  const t = labels[getActiveLanguage()];
  return <>
    <div className="form-row">
      <label>{t[0]}<input type="date" value={filters.from} onChange={e => onChange({ ...filters, from: e.target.value })} /></label>
      <label>{t[1]}<input type="date" value={filters.to} onChange={e => onChange({ ...filters, to: e.target.value })} /></label>
    </div>
    <div className="form-row">
      <label>{translate("events.type")}<select value={filters.kind} onChange={e => onChange({ ...filters, kind: e.target.value })}>
        <option value="">{t[2]}</option>
        {kinds.map(kind => <option key={kind.value} value={kind.value}>{translate(kind.label)}</option>)}
      </select></label>
      <label>{translate("events.locationBuilding")}<select value={filters.location} onChange={e => onChange({ ...filters, location: e.target.value })}>
        <option value="">{t[3]}</option>
        {locations.map(location => <option key={location} value={location}>{location}</option>)}
      </select></label>
    </div>
    <div className="form-actions" style={{ flexWrap: "wrap" }}>
      <button type="button" className="button button-secondary" onClick={() => onChange({ ...filters, ...schedulePeriod(today, "month") })}>{t[4]}</button>
      <button type="button" className="button button-secondary" onClick={() => onChange({ ...filters, ...schedulePeriod(today, "previousMonth") })}>{t[5]}</button>
      <button type="button" className="button button-secondary" onClick={() => onChange({ ...filters, from: today.slice(0, 4) + "-01-01", to: today })}>{t[6]}</button>
      <button type="button" className="button button-secondary" onClick={() => onChange(emptyAttendanceFilters)}>{t[7]}</button>
    </div>
  </>;
}
