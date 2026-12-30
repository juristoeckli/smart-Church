import { getActiveLanguage } from "./i18n";
import { schedulePeriod, shiftScheduleRange, type EventDateRange } from "./event-date-range";

const labels = {
  en: ["Date range", "From", "Through", "This week", "This month", "Next month", "End date must be on or after the start date."],
  de: ["Zeitraum", "Von", "Bis", "Diese Woche", "Dieser Monat", "Nächster Monat", "Das Enddatum darf nicht vor dem Startdatum liegen."],
  fr: ["Période", "Du", "Au", "Cette semaine", "Ce mois", "Mois prochain", "La date de fin doit être égale ou postérieure à la date de début."],
  it: ["Periodo", "Dal", "Al", "Questa settimana", "Questo mese", "Mese prossimo", "La data finale non può precedere quella iniziale."],
};

export const planningPeriods = ["sunday", "nextWeek", "next28"] as const;
export function planningPeriodLabels() {
  return {
    en: ["Upcoming Sunday", "Next week", "Next 28 days"],
    de: ["Kommender Sonntag", "Nächste Woche", "Nächste 28 Tage"],
    fr: ["Dimanche à venir", "Semaine prochaine", "28 prochains jours"],
    it: ["Domenica in arrivo", "Prossima settimana", "Prossimi 28 giorni"],
  }[getActiveLanguage()];
}

export const rangeLabel = () => labels[getActiveLanguage()][0];

export function EventDateRangeControls({ today, range, onChange }: {
  today: string; range: EventDateRange; onChange: (next: EventDateRange) => void;
}) {
  const t = labels[getActiveLanguage()];
  const [back, forward, earlier, later] = {
    en: ["Previous range", "Next range", "One week earlier", "One week later"],
    de: ["Vorheriger Zeitraum", "Nächster Zeitraum", "Eine Woche früher", "Eine Woche später"],
    fr: ["Période précédente", "Période suivante", "Une semaine avant", "Une semaine après"],
    it: ["Periodo precedente", "Periodo successivo", "Una settimana prima", "Una settimana dopo"],
  }[getActiveLanguage()];
  const step = (direction: -1 | 1, label: string, week = false) => {
    const target = shiftScheduleRange(range, direction, week);
    return <button type="button" className="button button-secondary" disabled={!target}
      title={target ? target.from + " – " + target.to : undefined} onClick={() => target && onChange(target)}>{label}</button>;
  };
  const invalid = Boolean(range.from && range.to && range.from > range.to);
  return <div className="form-actions" role="group" aria-label={t[0]} style={{ flexWrap: "wrap", alignItems: "end" }}>
    <label className="event-role-category-filter">{t[1]}<input type="date" value={range.from} max={range.to || undefined}
      aria-invalid={invalid} onChange={e => onChange({ ...range, from: e.target.value })} /></label>
    <label className="event-role-category-filter">{t[2]}<input type="date" value={range.to} min={range.from || undefined}
      aria-invalid={invalid} onChange={e => onChange({ ...range, to: e.target.value })} /></label>
    {step(-1, back)}{step(1, forward)}
    {range.from && range.from === range.to && <>{step(-1, earlier, true)}{step(1, later, true)}</>}
    {(["week", "month", "nextMonth"] as const).map((period, i) =>
      <button type="button" className="button button-secondary" key={period}
        onClick={() => onChange(schedulePeriod(today, period))}>{t[i + 3]}</button>)}
    {planningPeriods.map((period, i) => <button type="button" className="button button-secondary" key={period}
      onClick={() => onChange(schedulePeriod(today, period))}>{planningPeriodLabels()[i]}</button>)}
    {invalid && <span role="alert">{t[6]}</span>}
  </div>;
}
