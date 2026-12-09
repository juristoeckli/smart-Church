import { useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";

export type InitialSeriesAdjustments = { excludedDates: string[]; extraDates: { startsAt: string; endsAt: string }[] };
export const emptyInitialSeriesAdjustments = (): InitialSeriesAdjustments => ({ excludedDates: [], extraDates: [] });
const adjustmentLimit = 100;

const labels = {
  en: { legend: "Individual series dates", excluded: "Excluded dates", date: "Date to exclude", exclude: "Exclude date", additional: "Additional dates",
    start: "Additional start", end: "Additional end", lastDay: "Last day (inclusive)", add: "Add date", clear: "Clear series dates", remove: "Remove {date}", duplicate: "That start is already listed.",
    range: "Choose a valid start and end in order.", limit: "You can add up to 100 entries to each list.",
    reviewExcluded: "Change or remove skipped dates that fall outside this repeat pattern.", reviewExtra: "Change or remove extra dates that coincide with regular occurrences.",
    help: "Exclude dates that match the repeat pattern. Additional dates must start at a different time from the regular appointments." },
  de: { legend: "Einzelne Serientermine", excluded: "Ausgelassene Termine", date: "Datum zum Auslassen", exclude: "Datum auslassen", additional: "Zusätzliche Termine",
    start: "Zusätzlicher Beginn", end: "Zusätzliches Ende", lastDay: "Letzter Tag (einschliesslich)", add: "Datum hinzufügen", clear: "Terminänderungen leeren", remove: "{date} entfernen", duplicate: "Dieser Beginn ist bereits eingetragen.",
    range: "Wähle einen gültigen Beginn und ein gültiges Ende in der richtigen Reihenfolge.", limit: "Jede Liste kann bis zu 100 Einträge enthalten.",
    reviewExcluded: "Ändere oder entferne ausgelassene Termine ausserhalb dieses Wiederholungsmusters.", reviewExtra: "Ändere oder entferne Zusatztermine, die mit regulären Terminen zusammenfallen.",
    help: "Lasse Termine aus, die zum Wiederholungsmuster passen. Zusätzliche Termine müssen zu einem anderen Zeitpunkt beginnen." },
  fr: { legend: "Dates particulières de la série", excluded: "Dates exclues", date: "Date à exclure", exclude: "Exclure la date", additional: "Dates supplémentaires",
    start: "Début supplémentaire", end: "Fin supplémentaire", lastDay: "Dernier jour (inclus)", add: "Ajouter la date", clear: "Effacer les changements de dates", remove: "Supprimer {date}", duplicate: "Ce début figure déjà dans la liste.",
    range: "Choisissez un début et une fin valides dans le bon ordre.", limit: "Chaque liste peut contenir jusqu’à 100 entrées.",
    reviewExcluded: "Modifiez ou supprimez les dates exclues qui ne suivent pas cette récurrence.", reviewExtra: "Modifiez ou supprimez les dates supplémentaires qui coïncident avec des dates de la série.",
    help: "Excluez les dates qui suivent la règle de répétition. Les dates supplémentaires doivent commencer à un autre moment que les rendez-vous réguliers." },
  it: { legend: "Singole date della serie", excluded: "Date escluse", date: "Data da escludere", exclude: "Escludi data", additional: "Date aggiuntive",
    start: "Inizio aggiuntivo", end: "Fine aggiuntiva", lastDay: "Ultimo giorno (incluso)", add: "Aggiungi data", clear: "Cancella le modifiche alle date", remove: "Rimuovi {date}", duplicate: "Questo inizio è già presente nell’elenco.",
    range: "Scegli un inizio e una fine validi nell’ordine corretto.", limit: "Ogni elenco può contenere fino a 100 voci.",
    reviewExcluded: "Modifica o rimuovi le date escluse che non seguono questa ricorrenza.", reviewExtra: "Modifica o rimuovi le date aggiuntive che coincidono con le date ricorrenti.",
    help: "Escludi le date che seguono la regola di ripetizione. Le date aggiuntive devono iniziare in un momento diverso dagli appuntamenti regolari." },
};
const locales = { en: "en-GB", de: "de-CH", fr: "fr-CH", it: "it-CH" } as const;

function extraTime(value: string, allDay: boolean) {
  return allDay ? value.slice(0, 10) + "T00:00:00" : value.length === 16 ? value + ":00" : value;
}

function allDayEnd(value: string) {
  const midnight = new Date(extraTime(value, true) + "Z");
  midnight.setUTCDate(midnight.getUTCDate() + 1);
  return midnight.toISOString().slice(0, 19);
}

export function duplicateInitialSeriesAdjustments(value: InitialSeriesAdjustments, allDay: boolean, language: UserLanguage) {
  const starts = value.extraDates.map(({ startsAt }) => extraTime(startsAt, allDay));
  return new Set(starts).size !== starts.length ? labels[language].duplicate : "";
}

export function initialSeriesAdjustmentsPayload(value: InitialSeriesAdjustments, allDay: boolean) {
  if (!value.excludedDates.length && !value.extraDates.length) return undefined;
  return {
    ...(value.excludedDates.length ? { excludedDates: value.excludedDates } : {}),
    ...(value.extraDates.length ? { extraDates: value.extraDates.map(({ startsAt, endsAt }) => ({
      startsAt: extraTime(startsAt, allDay), endsAt: allDay ? allDayEnd(endsAt) : extraTime(endsAt, false),
    })) } : {}),
  };
}

export function CalendarInitialSeriesAdjustments({ value, onChange, allDay, language, disabled, review }: {
  value: InitialSeriesAdjustments; onChange: (value: InitialSeriesAdjustments) => void; allDay: boolean; language: UserLanguage; disabled?: boolean;
  review?: { excludedDates: string[]; extraStarts: string[] };
}) {
  const [excluded, setExcluded] = useState("");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [error, setError] = useState("");
  const text = labels[language];
  const validationError = error || duplicateInitialSeriesAdjustments(value, allDay, language);
  const inputType = allDay ? "date" : "datetime-local";
  const inputValue = (value: string) => value.slice(0, allDay ? 10 : 16);
  const formatDate = (value: string, timed = false) => new Intl.DateTimeFormat(locales[language], {
    dateStyle: "medium", ...(timed ? { timeStyle: "short" } : {}), timeZone: "UTC",
  }).format(new Date(extraTime(value, !timed) + "Z"));

  function excludeDate() {
    if (!excluded || value.excludedDates.length >= adjustmentLimit) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(excluded)) { setError(text.range); return; }
    if (value.excludedDates.includes(excluded)) { setError(text.duplicate); return; }
    onChange({ ...value, excludedDates: [...value.excludedDates, excluded] });
    setExcluded(""); setError("");
  }

  function addDate() {
    const start = inputValue(newStart);
    const end = inputValue(newEnd);
    if (!start || !end || value.extraDates.length >= adjustmentLimit) return;
    const startsAt = extraTime(start, allDay);
    const endsAt = extraTime(end, allDay);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(startsAt)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(endsAt)
      || endsAt < startsAt || endsAt.startsWith("9999-12-31")) { setError(text.range); return; }
    if (value.extraDates.some(extra => extraTime(extra.startsAt, allDay) === startsAt)) { setError(text.duplicate); return; }
    onChange({ ...value, extraDates: [...value.extraDates, { startsAt, endsAt }] });
    setNewStart(""); setNewEnd(""); setError("");
  }

  return <fieldset className="church-calendar-initial-series-dates wide" disabled={disabled}>
    <legend>{text.legend}</legend>
    <small>{text.help}</small>
    {review && Boolean(review.excludedDates.length || review.extraStarts.length) && <div className="church-calendar-message church-calendar-error" role="status">
      {review.excludedDates.length > 0 && <p>{text.reviewExcluded} {review.excludedDates.map(date => formatDate(date)).join(", ")}</p>}
      {review.extraStarts.length > 0 && <p>{text.reviewExtra} {review.extraStarts.map(date => formatDate(date, !allDay)).join(", ")}</p>}
    </div>}
    <div className="church-calendar-series-date-inputs">
      <label>{text.date}<input type="date" value={excluded} onChange={event => { setExcluded(event.target.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); excludeDate(); } }} /></label>
      <button type="button" className="button button-secondary" disabled={!excluded || value.excludedDates.length >= adjustmentLimit} onClick={excludeDate}>{text.exclude}</button>
    </div>
    {value.excludedDates.length > 0 && <ul className="church-calendar-extra-date-list" aria-label={text.excluded}>{value.excludedDates.map(date => <li key={date}>
      <time dateTime={date}>{formatDate(date)}</time><button type="button" className="button button-secondary" onClick={() => {
        onChange({ ...value, excludedDates: value.excludedDates.filter(row => row !== date) }); setError("");
      }}>{text.remove.replace("{date}", formatDate(date))}</button>
    </li>)}</ul>}
    <div className="church-calendar-series-date-inputs">
      <label>{text.start}<input type={inputType} value={inputValue(newStart)} onChange={event => { setNewStart(event.target.value ? extraTime(event.target.value, allDay) : ""); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} /></label>
      <label>{allDay ? text.lastDay : text.end}<input type={inputType} value={inputValue(newEnd)} onChange={event => { setNewEnd(event.target.value ? extraTime(event.target.value, allDay) : ""); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addDate(); } }} /></label>
      <button type="button" className="button button-secondary" disabled={!inputValue(newStart) || !inputValue(newEnd) || value.extraDates.length >= adjustmentLimit} onClick={addDate}>{text.add}</button>
    </div>
    {value.extraDates.length > 0 && <ul className="church-calendar-extra-date-list" aria-label={text.additional}>{value.extraDates.map(({ startsAt, endsAt }) => {
      const starts = formatDate(startsAt, !allDay);
      const ends = formatDate(endsAt, !allDay);
      return <li key={startsAt}><span>{starts === ends ? starts : `${starts} – ${ends}`}</span>
        <button type="button" className="button button-secondary" onClick={() => {
          onChange({ ...value, extraDates: value.extraDates.filter(extra => extra.startsAt !== startsAt) }); setError("");
        }}>{text.remove.replace("{date}", starts)}</button>
      </li>;
    })}</ul>}
    {value.excludedDates.length >= adjustmentLimit || value.extraDates.length >= adjustmentLimit ? <small>{text.limit}</small> : null}
    {validationError && <p role="alert">{validationError}</p>}
    {(excluded || newStart || newEnd || value.excludedDates.length > 0 || value.extraDates.length > 0) && <div>
      <button type="button" className="button button-quiet" onClick={() => {
        onChange(emptyInitialSeriesAdjustments()); setExcluded(""); setNewStart(""); setNewEnd(""); setError("");
      }}>{text.clear}</button>
    </div>}
  </fieldset>;
}
