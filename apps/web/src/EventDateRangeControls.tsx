import { getActiveLanguage } from "./i18n";
import { schedulePeriod, type EventDateRange } from "./event-date-range";

const labels = {
  en: ["Date range", "From", "Through", "This week", "This month", "Next month", "End date must be on or after the start date."],
  de: ["Zeitraum", "Von", "Bis", "Diese Woche", "Dieser Monat", "Nächster Monat", "Das Enddatum darf nicht vor dem Startdatum liegen."],
  fr: ["Période", "Du", "Au", "Cette semaine", "Ce mois", "Mois prochain", "La date de fin doit être égale ou postérieure à la date de début."],
  it: ["Periodo", "Dal", "Al", "Questa settimana", "Questo mese", "Mese prossimo", "La data finale non può precedere quella iniziale."],
};

export const rangeLabel = () => labels[getActiveLanguage()][0];

export function EventDateRangeControls({ today, range, onChange }: {
  today: string; range: EventDateRange; onChange: (next: EventDateRange) => void;
}) {
  const t = labels[getActiveLanguage()];
  const invalid = Boolean(range.from && range.to && range.from > range.to);
  return <div className="form-actions" role="group" aria-label={t[0]} style={{ flexWrap: "wrap", alignItems: "end" }}>
    <label className="event-role-category-filter">{t[1]}<input type="date" value={range.from} max={range.to || undefined}
      aria-invalid={invalid} onChange={e => onChange({ ...range, from: e.target.value })} /></label>
    <label className="event-role-category-filter">{t[2]}<input type="date" value={range.to} min={range.from || undefined}
      aria-invalid={invalid} onChange={e => onChange({ ...range, to: e.target.value })} /></label>
    {(["week", "month", "nextMonth"] as const).map((period, i) =>
      <button type="button" className="button button-secondary" key={period}
        onClick={() => onChange(schedulePeriod(today, period))}>{t[i + 3]}</button>)}
    {invalid && <span role="alert">{t[6]}</span>}
  </div>;
}
