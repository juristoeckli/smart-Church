import { useState } from "react";
import { serviceRecurrenceDates, type EventRecurrence } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { formatUserDate } from "./date-format";

export type RepeatInterval = "" | EventRecurrence["interval"];

export function ServiceRecurrence({ start, interval, onInterval }: {
  start: string; interval: RepeatInterval; onInterval: (value: RepeatInterval) => void;
}) {
  const [until, setUntil] = useState<string>();
  const language = getActiveLanguage();
  const [monthly, last, preview, mismatch, skipped] = {
    en: ["Monthly by weekday", "Last weekday of each month", "Scheduled dates", "Choose the last occurrence of this weekday as the first date.", "Months without a fifth occurrence are skipped."],
    de: ["Monatlich nach Wochentag", "Letzter Wochentag im Monat", "Geplante Termine", "Wähle als ersten Termin das letzte Vorkommen dieses Wochentags im Monat.", "Monate ohne fünftes Vorkommen werden übersprungen."],
    fr: ["Chaque mois selon le jour", "Dernière occurrence du mois", "Dates prévues", "Choisissez la dernière occurrence de ce jour du mois comme première date.", "Les mois sans cinquième occurrence sont ignorés."],
    it: ["Mensile per giorno della settimana", "Ultima occorrenza del mese", "Date previste", "Scegli come prima data l’ultima occorrenza del giorno nel mese.", "I mesi senza quinta occorrenza vengono saltati."],
  }[language];
  const anchor = new Date(start + "T00:00:00Z");
  const valid = Number.isFinite(anchor.getTime());
  const offset = (days: number) => valid ? new Date(anchor.getTime() + days * 86400000).toISOString().slice(0, 10) : "";
  const weekday = valid ? new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(anchor) : "";
  const ordinal = Math.ceil(anchor.getUTCDate() / 7);
  const lastInMonth = valid && offset(7).slice(0, 7) !== start.slice(0, 7);
  const invalidLast = interval === "monthly_last" && !lastInMonth;
  const end = until ?? offset(90);
  const dates = interval ? serviceRecurrenceDates(start, end, interval) : [];
  return <section className="event-recurrence-controls">
    <label>{translate("events.repeat")}<select name="recurrence" value={interval}
      ref={node => { node?.setCustomValidity(invalidLast ? mismatch : ""); }}
      onChange={event => onInterval(event.target.value as RepeatInterval)}>
      <option value="">{translate("events.doesNotRepeat")}</option>
      <option value="weekly">{translate("events.everyWeek")}</option>
      <option value="biweekly">{translate("events.everyTwoWeeks")}</option>
      <option value="monthly">{translate("events.everyMonth")}</option>
      <option value="monthly_weekday">{monthly}{valid && " · " + weekday + " #" + ordinal}</option>
      <option value="monthly_last">{last}{valid && " · " + weekday}</option>
    </select></label>
    {interval && <label>{translate("events.repeatUntil")}<input type="date" name="recurrenceEndDate" required
      min={offset(1)} max={offset(366)} value={end} onChange={event => setUntil(event.target.value)} /></label>}
    <p>{translate("events.recurrenceHelp")}</p>
    {invalidLast && <p role="alert">{mismatch}</p>}
    {interval === "monthly_weekday" && ordinal === 5 && <p>{skipped}</p>}
    {dates.length > 0 && <SeriesDates key={start + interval} dates={dates} preview={preview} />}
  </section>;
}

function SeriesDates({ dates, preview }: { dates: string[]; preview: string }) {
  const [excluded, setExcluded] = useState<string[]>([]);
  const [skip, restore, first] = {
    en: ["Skip", "Restore all dates", "First service"],
    de: ["Auslassen", "Alle Termine wiederherstellen", "Erster Anlass"],
    fr: ["Ignorer", "Rétablir toutes les dates", "Premier événement"],
    it: ["Salta", "Ripristina tutte le date", "Primo evento"],
  }[getActiveLanguage()];
  const count = dates.filter(date => !excluded.includes(date)).length;
  return <details>
    <summary>{preview} ({count}{count !== dates.length && " / " + dates.length})</summary>
    {count !== dates.length && <button className="button button-secondary" type="button" onClick={() => setExcluded([])}>{restore}</button>}
    <ul>{dates.map((date, index) => {
      const time = <time dateTime={date}>{formatUserDate(date)}</time>;
      const omitted = excluded.includes(date);
      return <li key={date}>{index === 0 ? <>{first} · {time}</> : <label>
        <input type="checkbox" name="recurrenceExcludedDate" value={date} checked={omitted}
          onChange={() => setExcluded(current => current.includes(date) ? current.filter(item => item !== date) : [...current, date])} />
        {skip} {omitted ? <s>{time}</s> : time}
      </label>}</li>;
    })}</ul>
  </details>;
}
