import type { ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { matchesTeamStaffing } from "./staffing-directory";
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

export function OwnCalendarDuty({ event, matches }: { event: ServiceEvent; matches?: (position: ServicePosition) => boolean }) {
  if (event.cancelledAt) return null;
  const own = event.positions?.filter(position => position.canRespond && (!matches || matches(position))) ?? [];
  const confirmed = own.some((position) => (position.responseStatus ?? position.sourceResponseStatus) === "accepted");
  const requested = own.some((position) => (position.responseStatus ?? position.sourceResponseStatus ?? "pending") === "pending");
  if (!confirmed && !requested) return null;
  return <span className="schedule-calendar-own-duty">
    {confirmed && <span className="is-confirmed">{translate("events.ownDutyConfirmed")}</span>}
    {requested && <span className="is-requested">{translate("events.ownDutyRequested")}</span>}
  </span>;
}
