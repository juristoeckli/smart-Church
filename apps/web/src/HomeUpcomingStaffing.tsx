import { staffingLabel } from "./staffing-directory";
import { StaffingPerson } from "./StaffingPerson";
import type { Contact, ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { ArrowRight } from "lucide-react";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";
import { staffingCategoryKey, useStaffingCategories } from "./StaffingCategorySettings";

const previewSize = 6;

type Directory = { contacts: readonly Contact[]; openPerson?: (id: string) => void };
function RosterRows({ positions, contacts, openPerson }: Directory & { positions: ServicePosition[] }) {
  return <dl className="home-upcoming-staffing-roles">
    {positions.map((position, index) => {
      const status = position.responseStatus ?? position.sourceResponseStatus;
      const assigned = Boolean(staffingLabel(position) || position.contactId);
      return <div key={index}>
        <dt>{position.name}</dt>
        <dd>
          {assigned && <StaffingPerson person={position.contactId ? contacts.find(person => person.id === position.contactId) : undefined}
            position={position} openPerson={openPerson} />}
          {(!assigned || status || position.contactId) && <small>{translate(status === "accepted" ? "events.accepted" : status === "declined" ? "events.declined"
            : assigned ? "events.awaitingResponse" : "events.unassigned")}</small>}
        </dd>
      </div>;
    })}
  </dl>;
}

export function HomeUpcomingStaffing({ contacts, openPerson, departmentId, events, today, timeZone, onOpenEvent, onOpenSchedule }: Directory & {
  departmentId: string;
  events: readonly ServiceEvent[];
  today: string;
  timeZone: string;
  onOpenEvent: (id: string) => void;
  onOpenSchedule: () => void;
}) {
  const directory = useStaffingCategories(departmentId);
  if (directory.loading) return null;
  if (directory.error) return <section className="directory-card community-upcoming-card">
    <h2>{translate("overview.upcomingStaffing")}</h2>
    <button type="button" className="button button-secondary" onClick={directory.retry}>
      {{ en: "Retry loading staffing", de: "Dienste erneut laden", fr: "Recharger les services", it: "Ricarica i servizi" }[getActiveLanguage()]}
    </button>
  </section>;
  const hidden = new Set(directory.categories.filter(category => category.hiddenByDefault).map(category => category.key));
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const roster = events.flatMap(event => {
    if (event.cancelledAt || event.eventDate < today || (event.eventDate === today && !event.isAllDay && (event.endTime ?? event.startTime) < clock)) return [];
    const positions = (event.positions ?? []).filter(position => position.name.trim() && !hidden.has(staffingCategoryKey(position.category)));
    return positions.length ? [{ event, positions }] : [];
  }).sort((a, b) => a.event.eventDate.localeCompare(b.event.eventDate) || a.event.startTime.localeCompare(b.event.startTime)
    || a.event.title.localeCompare(b.event.title) || a.event.id.localeCompare(b.event.id)).slice(0, 4);

  if (!roster.length) return null;
  return <section className="directory-card community-upcoming-card home-upcoming-staffing" aria-label={translate("overview.upcomingStaffing")}>
    <div className="directory-heading">
      <h2>{translate("overview.upcomingStaffing")}</h2>
      <button type="button" className="button button-secondary" onClick={onOpenSchedule}>
        {translate("overview.openCalendar")} <ArrowRight size={14} />
      </button>
    </div>
    <ul className="community-upcoming-list">
      {roster.map(({ event, positions }) => <li key={event.id}>
        <button type="button" className="community-upcoming-item community-upcoming-button" onClick={() => onOpenEvent(event.id)}>
          <span className="community-upcoming-date">{formatUserDate(event.eventDate)}</span>
          <div><strong>{event.title}</strong>
            <small>{event.isAllDay ? translate("overview.allDay") : event.startTime + (event.endTime ? "–" + event.endTime : "")}</small>
          </div>
        </button>
        <RosterRows contacts={contacts} openPerson={openPerson} positions={positions.slice(0, previewSize)} />
        {positions.length > previewSize && <details>
          <summary>{translate("overview.moreStaffingRoles").replace("{count}", String(positions.length - previewSize))}</summary>
          <RosterRows contacts={contacts} openPerson={openPerson} positions={positions.slice(previewSize)} />
        </details>}
      </li>)}
    </ul>
  </section>;
}
