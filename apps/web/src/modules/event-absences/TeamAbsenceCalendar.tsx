import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getActiveLanguage, translate } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { calendarLabels } from "./team-calendar-labels";
import { absenceDayLabels, type AbsencePeriod, absenceDay, addAbsenceDays as shift } from "./absence-days";
import "./team-calendar.css";

type Calendar = {
  overnightDate?: string;
  people: { dayKeys?: Record<string, string>; displayName: string; categories: string[]; duties?: {role: string; category: string | null; accepted: boolean}[]; absences: AbsencePeriod[] }[];
  roles?: string[]; categories: string[]; hasMore: boolean;
  conflicts?: Record<string, { role: string; category: string | null; start: string | null; accepted: boolean }[]>;
  conflictsTruncated?: boolean;
  daily?: Record<string, number>; total?: number;
};
type Props = { initialDate?: string; eventId?: string; departmentId: string; timeZone: string; revision: number;
  onConflicts?: (from: string, to: string, category: string, person: string, eventOnly: boolean, dayKey?: string, role?: string, response?: string) => void };

export function DutyResponseFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const language = getActiveLanguage();
  return <label>{{ en: "Duty response", de: "Dienstantwort", fr: "Réponse au service", it: "Risposta al servizio" }[language]}
    <select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{calendarLabels[language].all}</option>
      <option value="accepted">{translate("events.accepted")}</option>
      <option value="pending">{translate("events.awaitingResponse")}</option>
    </select>
  </label>;
}

export function TeamAbsenceCalendar(props: Props) {
  const [open, setOpen] = useState(Boolean(props.initialDate));
  return <details className="event-absences-panel team-calendar" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{calendarLabels[getActiveLanguage()].title}</summary>
    {open && <CalendarBody {...props} />}
  </details>;
}

function CalendarBody({ initialDate, eventId, departmentId, timeZone, revision, onConflicts }: Props) {
  const language = getActiveLanguage();
  const t = calendarLabels[language];
  const summary = {
    en: ["People absent during this period", "Daily counts include partial days and all matching pages."],
    de: ["Abwesende Personen im Zeitraum", "Die Tageszahlen umfassen auch stundenweise Abwesenheiten und alle Ergebnisseiten."],
    fr: ["Personnes absentes sur la période", "Les totaux quotidiens incluent les absences partielles et toutes les pages de résultats."],
    it: ["Persone assenti nel periodo", "I totali giornalieri includono le assenze parziali e tutte le pagine dei risultati."],
  }[language];
  const searchDuty = {
    en: "Search duty conflicts by name and date", de: "Dienstkonflikte nach Name und Datum suchen",
    fr: "Rechercher les conflits par nom et date", it: "Cerca conflitti per nome e data",
  }[language];
  const today = absenceDay(timeZone);
  const [showConflicts, setShowConflicts] = useState(false);
  const [conflictLabel, unavailable] = {
    en: ["Show duty conflicts", "Conflict details unavailable. Try a narrower date range."],
    de: ["Dienstkonflikte anzeigen", "Konfliktdetails nicht verfügbar. Wähle einen kürzeren Zeitraum."],
    fr: ["Afficher les conflits de service", "Détails indisponibles. Réduisez la période."],
    it: ["Mostra conflitti di servizio", "Dettagli non disponibili. Riduci il periodo."],
  }[language];
  const [overlaps, setOverlaps] = useState(true);
  const [eventOnly, setEventOnly] = useState(Boolean(eventId));
  const [from, setFrom] = useState(initialDate ?? today);
  const [days, setDays] = useState(initialDate ? 1 : 7);
  const [awayOn, setAwayOn] = useState("");
  const allDays = { en: "Show all days", de: "Alle Tage anzeigen", fr: "Afficher tous les jours", it: "Mostra tutti i giorni" }[language];
  const [page, setPage] = useState(1);
  const [responseFilter, setResponseFilter] = useState("");
  const [role, setRole] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Calendar }>();
  const dates = Array.from({ length: days }, (_, i) => shift(from, i));
  const to = dates[days - 1];
  const parameters = new URLSearchParams({ from, to, ...(showConflicts ? { conflicts: "true" } : {}), ...(eventOnly && eventId ? { eventId, ...(overlaps && days === 1 ? { overlaps: "true" } : {}) } : {}), page: String(page), ...(awayOn ? { awayOn } : {}), ...(responseFilter ? { response: responseFilter } : {}), ...(role ? { role } : {}), ...(category ? { category } : {}), ...(query ? { q: query } : {}) }).toString();
  const key = JSON.stringify([departmentId, parameters, revision, retry]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/modules/event-absences/team-calendar?" + parameters, {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json() as Calendar;
        if (!Array.isArray(data.people) || !Array.isArray(data.categories)) throw new Error();
        if (!controller.signal.aborted) setResult({ key, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key });
      }
    }
    void load();
    return () => controller.abort();
  }, [departmentId, key, parameters]);
  const ready = result?.key === key;
  const data = ready ? result?.data : undefined;
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(language, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function move(date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "0001-01-01" || date > "9999-12-01") return;
    if (date !== initialDate) setEventOnly(false);
    setFrom(date);
    setAwayOn("");
    setPage(1);
  }

  return <>
    <p>{t.help}</p>
    <form className="event-absences-range" onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setPage(1); }}>
      {eventId && <label><input type="checkbox" checked={eventOnly} onChange={e => {
        setEventOnly(e.target.checked); setPage(1); setAwayOn(""); setCategory("");
        if (e.target.checked && initialDate) { setFrom(initialDate); setDays(1); }
      }} />{{en:"Only volunteers assigned to this event", de:"Nur Mitarbeitende dieses Anlasses",
        fr:"Uniquement les bénévoles affectés à cet événement", it:"Solo volontari assegnati a questo evento"}[language]}</label>}
      {eventOnly && days === 1 && <label><input type="checkbox" checked={overlaps}
        onChange={e => { setOverlaps(e.target.checked); setPage(1); setAwayOn(""); }} />
        {{en:"Overlaps service time", de:"Überschneidung mit der Anlasszeit",
          fr:"Pendant l’événement", it:"Durante l’evento"}[language]}</label>}
      <label>{t.from}<input type="date" value={from} max="9999-12-01" onChange={event => move(event.target.value)} /></label>
      <label>{t.period}<select value={days} onChange={event => { setDays(Number(event.target.value)); setAwayOn(""); setPage(1); }}>
        {[1,7,14,31].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>{t.category}<select value={category} onChange={event => { setCategory(event.target.value); setRole(""); setPage(1); }}>
        <option value="">{t.all}</option>
        {[...new Set([...(data?.categories ?? []), category])].filter(Boolean).map(name =>
          <option key={name} data-no-translate value={name}>{name}</option>)}
      </select></label>
      <label>{{en:"Staff role", de:"Dienst", fr:"Rôle", it:"Ruolo"}[language]}
        <select value={role} onChange={event => { setRole(event.target.value); setPage(1); }}>
          <option value="">{t.all}</option>
          {[...new Set([...(data?.roles ?? []), role])].filter(Boolean).map(name =>
            <option key={name} data-no-translate value={name}>{name}</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={showConflicts} onChange={e => setShowConflicts(e.target.checked)} />
        {conflictLabel}</label>
      <DutyResponseFilter value={responseFilter} onChange={next => { setResponseFilter(next); setPage(1); }} />
      <label>{t.person}<input type="search" value={search} maxLength={80} onChange={event => setSearch(event.target.value)} /></label>
      <button className="button button-secondary" type="submit">{t.apply}</button>
    </form>
    <div className="event-absence-actions">
      <button className="button button-secondary" type="button" aria-label={t.earlier} onClick={() => move(shift(from,-days))}><ChevronLeft size={16} /></button>
      <button className="button button-secondary" type="button" onClick={() => move(today)}>{t.today}</button>
      <button className="button button-secondary" type="button" aria-label={t.later} onClick={() => move(shift(from,days))}><ChevronRight size={16} /></button>
      <strong>{formatUserDate(from)} – {formatUserDate(to)}</strong><small>{timeZone}</small>
      {onConflicts && !!data?.people.length && <button type="button" className="button button-secondary"
        onClick={() => onConflicts(awayOn || from, awayOn || to, category, query, eventOnly, undefined, role, responseFilter)}>
        {{ en: "View duty conflicts", de: "Dienstkonflikte anzeigen", fr: "Voir les conflits de service", it: "Mostra conflitti di servizio" }[language]}
      </button>}
    </div>
    {awayOn && <div className="event-absence-actions">
      <strong>{t.away} · {formatUserDate(awayOn)}{data?.daily && " · " + (data.daily[awayOn] ?? 0)}</strong>
      <button type="button" className="button button-secondary" onClick={() => { setAwayOn(""); setPage(1); }}>{allDays}</button>
    </div>}
    {showConflicts && data?.people.length && (data.conflictsTruncated || !data.conflicts)
      ? <p role="alert">{unavailable}</p> : null}
    {!ready ? <p role="status">{t.loading}</p> : !data ? <p role="alert">{t.failed} <button type="button" className="button button-secondary"
      onClick={() => setRetry(value => value + 1)}>{t.retry}</button></p> :
      !data.people.length ? <p role="status">{t.empty}</p> :
        <div className="event-conflict-table-wrap" tabIndex={0} role="region" aria-label={t.title}>
          <table>
            {data.total !== undefined && <caption>{summary[0]} · {data.total}. {summary[1]}</caption>}
            <thead><tr><th scope="col">{t.person}</th>{dates.map(day =>
            <th key={day} scope="col" aria-current={day === today ? "date" : undefined}>{weekday.format(new Date(day))}<br/>{formatUserDate(day)}
              {data.daily && <small><button type="button" className="button button-secondary"
                aria-label={t.away + " · " + formatUserDate(day) + " · " + (data.daily[day] ?? 0)}
                disabled={!data.daily[day]} aria-pressed={day === awayOn}
                onClick={() => { setAwayOn(day === awayOn ? "" : day); setPage(1); }}>
                {t.away} · {data.daily[day] ?? 0}</button></small>}</th>)}</tr></thead>
            <tbody>{data.people.map((person,index) => <tr key={index}>
              <th scope="row" data-no-translate>{person.displayName}
                {person.duties?.length ? person.duties.map((duty, slot) => <small key={slot}>
                  {[duty.category, duty.role, translate(duty.accepted ? "events.accepted" : "events.awaitingResponse")].filter(Boolean).join(" · ")}
                </small>) : <small>{person.categories.join(", ")}</small>}
              </th>
              {dates.map(day => {
                const unique = absenceDayLabels(person.absences, day, time, t.away);
                if (data.overnightDate) {
                  const next = data.overnightDate;
                  for (const label of absenceDayLabels(person.absences, next, time, t.away)) {
                    unique.push(formatUserDate(next) + " " + label);
                  }
                }
                const key = person.dayKeys?.[day];
                const duties = (showConflicts && key ? data.conflicts?.[key] ?? [] : []).map(duty =>
                  [duty.start ?? translate("events.allDay"), duty.category, duty.role,
                    translate(duty.accepted ? "events.accepted" : "events.awaitingResponse")].filter(Boolean).join(" · "));
                const content = <>{unique.map(label => <span key={label}>{label}</span>)}
                  {duties.map((duty, index) => <small key={index} data-no-translate>⚠ {duty}</small>)}</>;
                const personName = person.displayName.trim();
                return <td key={day}>{onConflicts && unique.length > 0 && personName && personName.length <= 120
                  ? <button type="button" className="team-calendar-conflict" title={searchDuty}
                      aria-label={[searchDuty, personName, formatUserDate(day), ...unique, ...duties].join(" · ")}
                      onClick={() => onConflicts(day, day, category, personName, eventOnly, person.dayKeys?.[day], role, responseFilter)}>{content}</button>
                  : content}</td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>}
    {(page > 1 || data?.hasMore) && <nav className="event-absence-actions" aria-label={t.title}>
      <button className="button button-secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t.previous}</button>
      <span>{page}</span>
      <button className="button button-secondary" type="button" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>{t.next}</button>
    </nav>}
  </>;
}
