import type { ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { dutyResponse, staffingAssignment, matchesTeamStaffing } from "./staffing-directory";
import { personalRoleLabel } from "./OwnDutyExports";
import { orderStaffingPositions } from "./staffing-role-display";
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
  const teams = new Map<string, ReturnType<typeof orderStaffingPositions>>();
  for (const slot of orderStaffingPositions(event.positions ?? [])) {
    if (!slot.position.name.trim() || !matches(slot.position)) continue;
    const key = slot.position.category?.trim().normalize("NFC").toLowerCase() ?? "";
    const team = teams.get(key);
    if (team) team.push(slot);
    else teams.set(key, [slot]);
  }
  function renderSlot({ position, index }: { position: ServicePosition; index: number }) {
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
  }
  return <>{[...teams].map(([key, slots]) => {
    const name = slots[0].position.category?.trim();
    if (!name) return <div key={key}>{slots.map(renderSlot)}</div>;
    const gaps = slots.filter(slot => matchesTeamStaffing(slot.position, "cover")).length;
    return <details key={key} className="calendar-roster-team" open>
      <summary><bdi data-no-translate>{name}</bdi> ({slots.length})
        {gaps > 0 && <span> · {labels[getActiveLanguage()][0]} {gaps}</span>}
      </summary>
      {slots.map(renderSlot)}
    </details>;
  })}</>;
}

export function OwnCalendarDuty({ event, matches }: { event: ServiceEvent; matches?: (position: ServicePosition) => boolean }) {
  if (event.cancelledAt) return null;
  const duties = (event.positions ?? []).flatMap((position, index) =>
    position.canRespond && (!matches || matches(position)) ? [{ position, index }] : []);
  const badges = (["accepted", "pending", "assigned", "declined"] as const).map(status => {
    if (!matches && status === "declined") return null;
    const roles = duties.filter(({ position }) => (dutyResponse(position) ?? "assigned") === status);
    if (!roles.length) return null;
    const names = roles.map(({ position, index }) => personalRoleLabel(event, position, index)).join(", ");
    const label = status === "accepted" ? translate("events.ownDutyConfirmed")
      : status === "pending" ? translate("events.ownDutyRequested")
      : status === "assigned" ? { en: "Assigned", de: "Eingeteilt", fr: "Affecté", it: "Assegnato" }[getActiveLanguage()]
      : translate("events.declined");
    return <span key={status} className={status === "accepted" ? "is-confirmed" : status === "pending" ? "is-requested" : status === "assigned" ? "is-assigned" : "is-declined"}
      title={label + " · " + names}>{label}{matches && <> · <bdi data-no-translate>{names}</bdi></>}</span>;
  });
  return badges.some(Boolean) ? <span className="schedule-calendar-own-duty">{badges}</span> : null;
}
