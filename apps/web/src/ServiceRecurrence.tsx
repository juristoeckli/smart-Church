import { downloadServiceCsv } from "./service-exports";
import { staffingEndDate, restoreConflicts, visibleDutySlots, type ScheduleDraft } from "./staffing-directory";
import type { ServiceEvent } from "@smart-church/contracts";
import { useState } from "react";
import { seriesDutyRosters, serviceRecurrenceDates, type EventRecurrence } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { formatUserDate } from "./date-format";

export type RepeatInterval = "" | EventRecurrence["interval"];

type ScheduleReview = {
  qualifications: readonly { id: string; name: string; expirations?: Record<string, string> }[];
  departmentId: string; csrfToken: string; staffNames: ReadonlyMap<string, string>; events: readonly ServiceEvent[]; draft: Omit<ScheduleDraft, "eventDate"> };

export function ServiceRecurrence({ start, interval, onInterval, review }: {
  review?: ScheduleReview;
  start: string; interval: RepeatInterval; onInterval: (value: RepeatInterval) => void;
}) {
  const [until, setUntil] = useState<{ anchor: string; date: string }>();
  const [requested, setRequested] = useState<string>();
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
  const resetEnd = valid && until && until.anchor !== start && (until.date < offset(1) || until.date > offset(366));
  const end = resetEnd ? offset(90) : until?.date ?? offset(90);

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
    {interval && resetEnd && requested === undefined && <p role="status">{{
      en: "The previous end date is outside the new range. Review the suggested end date before saving.",
      de: "Das bisherige Enddatum liegt ausserhalb des neuen Zeitraums. Bitte vor dem Speichern den Vorschlag prüfen.",
      fr: "La date de fin précédente est hors de la nouvelle période. Vérifiez la date proposée avant d’enregistrer.",
      it: "La data finale precedente è fuori dal nuovo intervallo. Verifica la data proposta prima di salvare."
    }[language]}</p>}
    {interval && <SeriesDates key={start + interval} start={start} interval={interval} preview={preview}
      review={review} requested={requested} setRequested={setRequested} end={end} min={offset(1)} max={offset(366)} onEnd={date => setUntil({ anchor: start, date })} />}
    <p>{translate("events.recurrenceHelp")}</p>
    {invalidLast && <p role="alert">{mismatch}</p>}
    {interval === "monthly_weekday" && ordinal === 5 && <p>{skipped}</p>}
  </section>;
}

function SeriesDates({ start, interval, preview, end, min, max, onEnd, requested, setRequested, review }: {
  review?: ScheduleReview;
  requested?: string; setRequested: (value: string | undefined) => void;
  start: string; interval: EventRecurrence["interval"]; preview: string;
  end: string; min: string; max: string; onEnd: (value: string) => void;
}) {
  const byCount = requested !== undefined;
  const [finish, number, available, finalDate] = {
    en: ["End series", "Number of services", "Available within one year", "Last service"],
    de: ["Serienende", "Anzahl Anlässe", "Innerhalb eines Jahres möglich", "Letzter Anlass"],
    fr: ["Fin de la série", "Nombre de célébrations", "Disponibles sur un an", "Dernière célébration"],
    it: ["Fine della serie", "Numero di celebrazioni", "Disponibili in un anno", "Ultima celebrazione"],
  }[getActiveLanguage()];
  const [excluded, setExcluded] = useState<string[]>([]);
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [move, undo, conflict, actual] = {
    en: ["Move", "Undo move", "Choose a distinct date for each service within the next year.", "Final dates"],
    de: ["Verschieben", "Zurücksetzen", "Wähle für jeden Anlass ein eigenes Datum innerhalb eines Jahres.", "Endgültige Termine"],
    fr: ["Déplacer", "Annuler le déplacement", "Choisissez une date distincte pour chaque événement dans l’année.", "Dates finales"],
    it: ["Sposta", "Annulla spostamento", "Scegli una data distinta per ogni evento entro un anno.", "Date definitive"],
  }[getActiveLanguage()];
  const [skip, restore, first] = {
    en: ["Skip", "Restore all dates", "First service"],
    de: ["Auslassen", "Alle Termine wiederherstellen", "Erster Anlass"],
    fr: ["Ignorer", "Rétablir toutes les dates", "Premier événement"],
    it: ["Salta", "Ripristina tutte le date", "Primo evento"],
  }[getActiveLanguage()];
  const candidates = serviceRecurrenceDates(start, byCount ? max : end, interval);
  const included = candidates.filter(date => !excluded.includes(date));
  const amount = Number(requested);
  const last = byCount && Number.isInteger(amount) && amount >= 2 ? included[amount - 1] : undefined;
  const dates = last ? candidates.slice(0, candidates.indexOf(last) + 1) : candidates;
  const count = last ? amount : included.length;
  const activeMoves = dates.flatMap(from => !excluded.includes(from) && moves[from] !== undefined ? [{ from, to: moves[from] }] : []);
  const finalDates = activeMoves.length ? serviceRecurrenceDates(start, last ?? (byCount ? max : end), interval,
    dates.filter(date => excluded.includes(date)), activeMoves) : [];
  const invalidMove = activeMoves.length > 0 && finalDates.length === 0;
  const scheduledDates = activeMoves.length ? finalDates : included.slice(0, count);
  const draft = review?.draft;
  const validSchedule = !invalidMove && (!byCount || Boolean(last)) && scheduledDates.length >= 2;
  const [exportLabel, ...headings] = {
    en: ["Export draft dates", "Original date", "Start date", "Start", "End date", "End", "Location", "Room"],
    de: ["Terminentwurf exportieren", "Ursprünglicher Termin", "Startdatum", "Beginn", "Enddatum", "Ende", "Ort", "Raum"],
    fr: ["Exporter les dates prévues", "Date initiale", "Date de début", "Début", "Date de fin", "Fin", "Lieu", "Salle"],
    it: ["Esporta date previste", "Data iniziale", "Data di inizio", "Inizio", "Data di fine", "Fine", "Luogo", "Sala"],
  }[getActiveLanguage()];
  function exportDates() {
    if (!draft || !validSchedule) return;
    const originals = new Map(activeMoves.map(move => [move.to, move.from]));
    downloadServiceCsv("service-draft-" + start + ".csv", [headings, ...scheduledDates.map(eventDate => [
      originals.get(eventDate) ?? eventDate, eventDate, draft.isAllDay ? translate("events.allDay") : draft.startTime,
      draft.isAllDay ? eventDate : staffingEndDate({ ...draft, eventDate }), draft.isAllDay ? "" : draft.endTime ?? "",
      draft.location, draft.room ?? ""
    ])]);
  }
  function resetMove(date: string) {
    setMoves(current => {
      const next = { ...current };
      delete next[date];
      return next;
    });
  }
  return <>
    <label>{finish}<select name="recurrenceMode" ref={node => { node?.setCustomValidity(invalidMove ? conflict : ""); }} value={byCount ? "count" : "date"}
      onChange={event => {
        const next = event.target.value === "count";
        if (next) setRequested(String(Math.max(2, included.length)));
        else {
          if (last) onEnd(last);
          setRequested(undefined);
        }
      }}>
      <option value="date">{translate("events.repeatUntil")}</option>
      <option value="count">{number}</option>
    </select></label>
    {byCount ? <>
      <label>{number}<input name="recurrenceCount" type="number" min={2} max={included.length} required
        value={requested} onChange={event => setRequested(event.target.value)} /></label>
      <input type="hidden" name="recurrenceEndDate" value={last ?? ""} />
      {last ? !invalidMove && <p>{finalDate} · {formatUserDate(finalDates.at(-1) ?? last)}</p> : <p role="alert">{available} · {included.length}</p>}
    </> : <label>{translate("events.repeatUntil")}<input type="date" name="recurrenceEndDate" required
      min={min} max={max} value={end} onChange={event => onEnd(event.target.value)} /></label>}
    {invalidMove && <p role="alert">{conflict}</p>}
    {dates.length > 0 && <details>
    <summary>{preview} ({count}{count !== dates.length && " / " + dates.length})</summary>
    {(count !== dates.length || activeMoves.length > 0) && <button className="button button-secondary" type="button"
      onClick={() => { setExcluded([]); setMoves({}); }}>{restore}</button>}
    <ul>{dates.map((date, index) => {
      const time = <time dateTime={date}>{formatUserDate(date)}</time>;
      const omitted = excluded.includes(date);
      const actualDate = moves[date] ?? date;
      const overnight = !omitted && !invalidMove && draft && !draft.isAllDay && draft.startTime && draft.endTime && draft.endTime < draft.startTime;
      return <li key={date}>{index === 0 ? <>{first} · {time}</> : <label>
        <input type="checkbox" name="recurrenceExcludedDate" value={date} checked={omitted}
          onChange={() => setExcluded(current => current.includes(date) ? current.filter(item => item !== date) : [...current, date])} />
        {skip} {omitted ? <s>{time}</s> : time}
      </label>}
      {index > 0 && !omitted && (moves[date] === undefined
        ? <button className="button button-quiet" type="button" aria-label={move + " " + formatUserDate(date)}
            onClick={() => setMoves(current => ({ ...current, [date]: date }))}>{move}</button>
        : <>
          <label>{move} · {formatUserDate(date)}
            <input type="date" name={"recurrenceMove:" + date} required min={min} max={max} value={moves[date]}
              onChange={event => { const value = event.target.value; setMoves(current => ({ ...current, [date]: value })); }} />
          </label>
          <button className="button button-quiet" type="button" onClick={() => resetMove(date)}>{undo}</button>
        </>)}
      {overnight && <small className="series-overnight"> · {draft.startTime} – {formatUserDate(staffingEndDate({ ...draft, eventDate: actualDate }))} {draft.endTime}</small>}
      </li>;
    })}</ul>
    {finalDates.length > 0 && <p role="status">{actual} · {finalDates.map(date => formatUserDate(date)).join(", ")}</p>}
    {draft && validSchedule && (draft.isAllDay || (draft.startTime && draft.startTime !== draft.endTime)) &&
      <button type="button" className="button button-secondary series-date-export" onClick={exportDates}>{exportLabel}</button>}
  </details>}
  {review && !invalidMove && (!byCount || last) && <SeriesConflicts review={review}
    dates={scheduledDates} />}
  </>;
}

function SeriesConflicts({ review: { departmentId, csrfToken, staffNames, draft, events, qualifications }, dates }: { review: ScheduleReview; dates: string[] }) {
  const [chosen, setChosen] = useState("");
  const [vacancies, setVacancies] = useState<Record<string, string>>({});
  if (!dates.length || (!draft.isAllDay && !draft.startTime) ||
    (!draft.room?.trim() && !draft.assetIds?.length && !draft.positions?.some(role => role.contactId))) return null;
  const [title, person, room, asset, note] = {
    en: ["Possible conflicts in the loaded schedule", "Volunteer", "Room", "Equipment", "Personal absences are not included."],
    de: ["Mögliche Konflikte im geladenen Plan", "Mitarbeitende", "Raum", "Ausrüstung", "Persönliche Abwesenheiten sind nicht enthalten."],
    fr: ["Conflits possibles dans le planning chargé", "Bénévole", "Salle", "Matériel", "Les absences personnelles ne sont pas incluses."],
    it: ["Possibili conflitti nel programma caricato", "Volontario", "Sala", "Attrezzatura", "Le assenze personali non sono incluse."],
  }[getActiveLanguage()];
  // A timed service may cross midnight in either direction.
  const nearby = new Map<string, ServiceEvent[]>();
  for (const event of events) {
    const bucket = nearby.get(event.eventDate);
    if (bucket) bucket.push(event);
    else nearby.set(event.eventDate, [event]);
  }
  const slots = visibleDutySlots(draft);
  const selected = dates.includes(chosen) ? chosen : dates[0];
  const keyFor = (date: string, slot: typeof slots[number]) => [date, slot.roleNumber - 1, slot.contactId].join(":");
  const open = dates.flatMap(date => slots.flatMap(slot => {
    const key = keyFor(date, slot);
    return vacancies[key] === slot.role ? [{ date, positionIndex: slot.roleNumber - 1, contactId: slot.contactId, slot, key }] : [];
  }));
  const rosters = seriesDutyRosters(dates, draft.positions ?? [], open);
  function toggle(key: string, role: string) {
    setVacancies(current => {
      const next = { ...current };
      if (next[key] === role) delete next[key];
      else next[key] = role;
      return next;
    });
  }
  const [leave, restore, dateLabel] = {
    en: ["Leave duties open on selected dates", "Restore assignment", "Service date"],
    de: ["Dienste an ausgewählten Terminen offenlassen", "Einteilung wiederherstellen", "Termin"],
    fr: ["Laisser des postes libres à certaines dates", "Rétablir l’affectation", "Date du service"],
    it: ["Lascia incarichi aperti in date specifiche", "Ripristina incarico", "Data del servizio"],
  }[getActiveLanguage()];
  const expired = slots.flatMap(slot => {
    const index = slot.roleNumber - 1;
    const required = draft.positions?.[index]?.qualificationIds ?? [];
    return qualifications.flatMap(qualification => {
      const expires = qualification.expirations?.[slot.contactId];
      if (!expires || !required.includes(qualification.id)) return [];
      const affected = dates.filter(date => date > expires && rosters?.get(date)?.[index]?.contactId === slot.contactId);
      return affected.length ? [{ slot, qualification, expires, affected }] : [];
    });
  });
  const [warning, leaveAffected] = {
    en: ["Qualification expires before assigned services", "Leave these duties open"],
    de: ["Qualifikation läuft vor eingeteilten Diensten ab", "Diese Dienste offenlassen"],
    fr: ["Qualification expirée avant les services attribués", "Laisser ces postes libres"],
    it: ["Qualifica in scadenza prima dei servizi assegnati", "Lascia aperti questi incarichi"],
  }[getActiveLanguage()];
  const conflicts = dates.flatMap(eventDate => restoreConflicts({ ...draft, eventDate, positions: rosters?.get(eventDate) },
    [-86400000, 0, 86400000].flatMap(offset => nearby.get(new Date(Date.parse(eventDate) + offset).toISOString().slice(0, 10)) ?? []))
    .map(match => ({ ...match, eventDate })));
  const contactIds = [...new Set(slots.map(slot => slot.contactId))];
  const body = JSON.stringify({ dates, contactIds, allDay: Boolean(draft.isAllDay),
    ...(!draft.isAllDay && { startTime: draft.startTime, endTime: draft.endTime || undefined }) });
  return <><details className="series-conflicts">
    <summary>{title} ({conflicts.length})</summary>
    <p>{note}</p>
    <ul>{conflicts.map(({ eventDate, event, sameRoom, volunteer, asset: shared }) =>
      <li key={eventDate + ":" + event.id}>
        <strong>{formatUserDate(eventDate)}</strong> · {[volunteer && person, sameRoom && room, shared && asset].filter(Boolean).join(", ")}
        <br /><span data-no-translate>{event.title} · {formatUserDate(event.eventDate)}{!event.isAllDay && " " + event.startTime}</span>
      </li>)}</ul>
  </details>
  {contactIds.length > 0 && <AbsenceReview key={departmentId + body} body={body} departmentId={departmentId}
    csrfToken={csrfToken} staffNames={staffNames} slots={slots} onChoose={setChosen} />}
  {expired.length > 0 && <div className="series-expiring" role="alert">
    <strong>{warning}</strong>
    <ul>{expired.map(({ slot, qualification, expires, affected }) =>
      <li key={slot.roleNumber + ":" + qualification.id}>
        <span data-no-translate>{staffNames.get(slot.contactId)} · {slot.role} · {qualification.name} · {formatUserDate(expires)}</span>
        <p>{affected.map(date => formatUserDate(date)).join(", ")}</p>
        <button type="button" className="button button-secondary" onClick={() => setVacancies(current => ({
          ...current, ...Object.fromEntries(affected.map(date => [keyFor(date, slot), slot.role])),
        }))}>{leaveAffected} ({affected.length})</button>
      </li>)}</ul>
  </div>}
  {slots.length > 0 && <details className="series-open-duties">
    <summary>{leave} ({open.length})</summary>
    <label>{dateLabel}<select value={selected} onChange={event => setChosen(event.target.value)}>
      {dates.map(date => <option key={date} value={date}>{formatUserDate(date)}</option>)}
    </select></label>
    <ul>{slots.map(slot => {
      const key = keyFor(selected, slot);
      return <li key={key}><label><input type="checkbox" checked={vacancies[key] === slot.role}
        onChange={() => toggle(key, slot.role)} />
        <span data-no-translate>{slot.roleNumber} · {slot.role} · {staffNames.get(slot.contactId)}</span>
      </label></li>;
    })}</ul>
    <ul>{open.map(({ key, date, slot }) => <li key={key}>
      <input type="hidden" name="recurrenceOpenDuty" value={key} />
      <span data-no-translate>{formatUserDate(date)} · {slot.role} · {staffNames.get(slot.contactId)}</span>
      <button type="button" className="button button-quiet" onClick={() => toggle(key, slot.role)}>{restore}</button>
    </li>)}</ul>
  </details>}
  </>;
}

type AbsenceResult = { incomplete: boolean; conflicts: { date: string; contactId: string }[] };
function AbsenceReview({ departmentId, csrfToken, staffNames, slots, body, onChoose }: Pick<ScheduleReview, "departmentId" | "csrfToken" | "staffNames"> & {
  slots: ReturnType<typeof visibleDutySlots>; body: string; onChoose: (date: string) => void;
}) {
  const [result, setResult] = useState<AbsenceResult | "busy" | "error">();
  const [check, unavailable, clear, partial, failed] = {
    en: ["Check personal absences", "Unavailable", "No recorded absences for linked volunteers.", "Some volunteers or times could not be checked.", "Absence check failed. Try again."],
    de: ["Persönliche Abwesenheiten prüfen", "Abwesend", "Keine Abwesenheiten für verknüpfte Personen erfasst.", "Einige Personen oder Zeiten konnten nicht geprüft werden.", "Prüfung fehlgeschlagen. Bitte erneut versuchen."],
    fr: ["Vérifier les absences personnelles", "Indisponible", "Aucune absence enregistrée pour les bénévoles liés.", "Certaines personnes ou heures n’ont pas pu être vérifiées.", "Échec de la vérification. Réessayez."],
    it: ["Controlla le assenze personali", "Assente", "Nessuna assenza registrata per i volontari collegati.", "Alcune persone o orari non sono stati verificati.", "Verifica non riuscita. Riprova."],
  }[getActiveLanguage()];
  async function load() {
    setResult("busy");
    try {
      const response = await fetch("/api/events/series-availability", { method: "POST", body,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken } });
      if (!response.ok) throw Error();
      const data = await response.json() as AbsenceResult;
      if (!Array.isArray(data?.conflicts) || typeof data.incomplete !== "boolean") throw Error();
      setResult(data);
    } catch { setResult("error"); }
  }
  return <div className="series-absence-review">
    <button type="button" className="button button-secondary" disabled={result === "busy"} onClick={load}>
      {check}{result === "busy" && "…"}</button>
    {result === "error" && <p role="alert">{failed}</p>}
    {typeof result === "object" && <div role="status">
      {result.incomplete && <p>{partial}</p>}
      {!result.incomplete && !result.conflicts.length && <p>{clear}</p>}
      {result.conflicts.length > 0 && <><strong>{unavailable} ({result.conflicts.length})</strong>
        <ul>{result.conflicts.map(({ date, contactId }) => <li key={date + contactId}>
          <button type="button" className="button button-quiet" data-no-translate onClick={event => {
            onChoose(date);
            const panel = event.currentTarget.closest("section")?.querySelector<HTMLDetailsElement>(".series-open-duties");
            if (panel) { panel.open = true; panel.querySelector("select")?.focus(); }
          }}>
          {[formatUserDate(date), staffNames.get(contactId), ...slots.filter(slot => slot.contactId === contactId).map(slot => slot.role)]
            .filter(Boolean).join(" · ")}
          </button>
        </li>)}</ul></>}
    </div>}
  </div>;
}
