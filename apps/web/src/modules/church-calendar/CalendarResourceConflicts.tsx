import { useEffect, useId, useRef } from "react";
import type { UserLanguage } from "@smart-church/contracts";

export type CalendarResourceConflict = { resourceId: string; resourceName: string; startsAt: string; endsAt: string };

function validWallTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return false;
  const instant = new Date(value + "Z");
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, value.length) === value;
}

export function calendarResourceConflicts(value: unknown): CalendarResourceConflict[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row: unknown) => {
    if (!row || typeof row !== "object") return [];
    const { resourceId, resourceName, startsAt, endsAt } = row as Record<string, unknown>;
    if (typeof resourceId !== "string" || !resourceId || typeof resourceName !== "string" || !resourceName.trim()
      || !validWallTime(startsAt) || !validWallTime(endsAt)) return [];
    return [{ resourceId, resourceName, startsAt, endsAt }];
  });
}

const copy = {
  en: { heading: "Resource booking conflicts", help: "Your appointment was not saved. Change the affected dates or resources, then try again.", zone: "Appointment time zone", allDay: "All day" },
  de: { heading: "Konflikte bei Ressourcenbuchungen", help: "Der Termin wurde nicht gespeichert. Ändere die betroffenen Termine oder Ressourcen und versuche es erneut.", zone: "Zeitzone des Termins", allDay: "Ganztägig" },
  fr: { heading: "Conflits de réservation de ressources", help: "Le rendez-vous n’a pas été enregistré. Modifiez les dates ou les ressources concernées, puis réessayez.", zone: "Fuseau horaire du rendez-vous", allDay: "Toute la journée" },
  it: { heading: "Conflitti nelle prenotazioni delle risorse", help: "L’appuntamento non è stato salvato. Modifica le date o le risorse interessate e riprova.", zone: "Fuso orario dell’appuntamento", allDay: "Tutto il giorno" },
} as const;
const locales = { en: "en-GB", de: "de-CH", fr: "fr-CH", it: "it-CH" } as const;

function inclusiveAllDayEnd(startsAt: string, endsAt: string) {
  const last = new Date(endsAt.slice(0, 10) + "T00:00:00Z");
  if (endsAt.slice(0, 10) > startsAt.slice(0, 10) && /^00:00(?::00)?$/.test(endsAt.slice(11))) {
    last.setUTCDate(last.getUTCDate() - 1);
  }
  return last;
}

export function CalendarResourceConflicts({ conflicts, language, timeZone, allDay }: {
  conflicts: CalendarResourceConflict[]; language: UserLanguage; timeZone: string; allDay: boolean;
}) {
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [conflicts]);
  const strings = copy[language];
  const locale = locales[language];
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  const dateTimeFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  const ordered = [...conflicts].sort((left, right) =>
    left.startsAt.slice(0, 10).localeCompare(right.startsAt.slice(0, 10))
    || left.resourceName.localeCompare(right.resourceName, locale)
    || left.resourceId.localeCompare(right.resourceId)
    || left.startsAt.localeCompare(right.startsAt) || left.endsAt.localeCompare(right.endsAt));
  const groups = new Map<string, Map<string, { name: string; slots: CalendarResourceConflict[] }>>();
  for (const conflict of ordered) {
    const date = conflict.startsAt.slice(0, 10);
    const resources = groups.get(date) ?? new Map();
    const resource = resources.get(conflict.resourceId) ?? { name: conflict.resourceName, slots: [] };
    resource.slots.push(conflict);
    resources.set(conflict.resourceId, resource);
    groups.set(date, resources);
  }
  return <section className="church-calendar-message church-calendar-error church-calendar-resource-conflicts" aria-labelledby={titleId}>
    <h3 id={titleId} ref={heading} tabIndex={-1}>{strings.heading}</h3>
    <p>{strings.help}</p>
    <p>{strings.zone} · {timeZone}</p>
    {Array.from(groups, ([date, resources]) => <div key={date}>
      <h4><time dateTime={date}>{dateFormat.format(new Date(date + "T00:00:00Z"))}</time></h4>
      <ul>{Array.from(resources, ([resourceId, resource]) => <li key={resourceId}>
        <strong data-no-translate>{resource.name}</strong>
        <ul>{resource.slots.map(({ startsAt, endsAt }, index) => {
          const key = `${startsAt}:${endsAt}:${index}`;
          if (allDay) {
            const through = inclusiveAllDayEnd(startsAt, endsAt);
            const throughDate = through.toISOString().slice(0, 10);
            return <li key={key}>{strings.allDay}{throughDate > date && <>
              {" · "}<time dateTime={date}>{dateFormat.format(new Date(date + "T00:00:00Z"))}</time>
              {" – "}<time dateTime={throughDate}>{dateFormat.format(through)}</time>
            </>}</li>;
          }
          return <li key={key}>
            <time dateTime={startsAt}>{timeFormat.format(new Date(startsAt + "Z"))}</time>
            {" – "}<time dateTime={endsAt}>{(endsAt.slice(0, 10) === date ? timeFormat : dateTimeFormat).format(new Date(endsAt + "Z"))}</time>
          </li>;
        })}</ul>
      </li>)}</ul>
    </div>)}
  </section>;
}
