import type { ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { staffingAssignment, matchesTeamStaffing } from "./staffing-directory";
import { personalRoleLabel } from "./OwnDutyExports";
import "./calendar-staffing.css";

const labels = {
  en: ["Needs cover", "Awaiting response", "Cancelled"],
  de: ["Ersatz gesucht", "Antwort ausstehend", "Abgesagt"],
  fr: ["À pourvoir", "En attente", "Annulé"],
  it: ["Da coprire", "In attesa", "Annullato"],
};

export function CalendarStaffing({ event, matches }: {
  event: ServiceEvent; matches?: (position: ServicePosition) => boolean;
}) {
  const [cover, waiting, cancelled] = labels[getActiveLanguage()];
  if (event.cancelledAt) return <span className="calendar-staffing is-cancelled">{cancelled}</span>;
  if (!matches) return null;
  const roles = event.positions?.filter(matches) ?? [];
  const gaps = roles.filter(role => matchesTeamStaffing(role, "cover"));
  const pending = roles.filter(role => matchesTeamStaffing(role, "awaiting"));
  return <>
    {gaps.length > 0 && <span className="calendar-staffing is-open" title={gaps.map(role => role.name).join(", ")}>{cover} · {gaps.length}</span>}
    {pending.length > 0 && <span className="calendar-staffing" title={pending.map(role => role.name).join(", ")}>{waiting} · {pending.length}</span>}
  </>;
}

export function CalendarRosterSlots({ event, matches, directory, open }: {
  event: ServiceEvent;
  matches: (position: ServicePosition) => boolean;
  directory: ReadonlyMap<string, string>;
  open: (event: ServiceEvent, index: number) => void;
}) {
  if (event.cancelledAt) return null;
  return <>{event.positions?.map((position, index) => {
    if (!position.name.trim() || !matches(position)) return null;
    const { status, assignee } = staffingAssignment(position, directory);
    const label = status === "Confirmed" ? translate("events.accepted") : status === "Declined" ? translate("events.declined")
      : status === "Unfilled" ? translate("events.unassigned") : status === "Requested" ? translate("events.awaitingResponse") : "";
    const role = position.name + " #" + (index + 1);
    return <button key={index} type="button" className="calendar-roster-slot" onClick={() => open(event, index)}
      aria-label={[event.title, position.category, role, assignee, label].filter(Boolean).join(" · ")}>
      <strong data-no-translate>{role}</strong>
      {assignee && <span data-no-translate>{assignee}</span>}
      {label && <span>{label}</span>}
    </button>;
  })}</>;
}

export function OwnCalendarDuty({ event, matches }: { event: ServiceEvent; matches?: (position: ServicePosition) => boolean }) {
  if (event.cancelledAt) return null;
  const duties = (event.positions ?? []).flatMap((position, index) =>
    position.canRespond && (!matches || matches(position)) ? [{ position, index }] : []);
  const badges = (["accepted", "pending", "declined"] as const).map(status => {
    if (!matches && status === "declined") return null;
    const roles = duties.filter(({ position }) => (position.responseStatus ?? position.sourceResponseStatus ?? "pending") === status);
    if (!roles.length) return null;
    const names = roles.map(({ position, index }) => personalRoleLabel(event, position, index)).join(", ");
    const label = status === "accepted" ? translate("events.ownDutyConfirmed")
      : status === "pending" ? translate("events.ownDutyRequested") : translate("events.declined");
    return <span key={status} className={status === "accepted" ? "is-confirmed" : status === "pending" ? "is-requested" : "is-declined"}
      title={label + " · " + names}>{label}{matches && <> · <bdi data-no-translate>{names}</bdi></>}</span>;
  });
  return badges.some(Boolean) ? <span className="schedule-calendar-own-duty">{badges}</span> : null;
}
