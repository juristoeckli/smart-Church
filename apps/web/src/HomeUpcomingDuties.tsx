import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { staffingEndDate } from "./staffing-directory";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";

type Duty = {
  id: string;
  title: string;
  eventDate: string;
  isAllDay: boolean;
  startTime: string;
  endTime?: string;
  location: string;
  positions: Array<{ name: string; responseStatus: "pending" | "accepted" | "assigned" }>;
};
type DutyResult = { events: Duty[]; hasMore: boolean };

export function HomeUpcomingDuties({ departmentId, revision, onOpenEvent, onOpenSchedule }: {
  departmentId: string;
  revision: number;
  onOpenEvent: (id: string) => void;
  onOpenSchedule: () => void;
}) {
  const [snapshot, setSnapshot] = useState<{ departmentId: string; result?: DutyResult; failed?: boolean }>();
  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    void fetch("/api/events/my-upcoming-duties", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as DutyResult;
      if (!Array.isArray(result.events)) throw new Error();
      if (!controller.signal.aborted) setSnapshot({ departmentId, result });
    }).catch(() => {
      if (!controller.signal.aborted) setSnapshot({ departmentId, failed: true });
    });
    return () => controller.abort();
  }, [departmentId, revision]);

  const current = snapshot?.departmentId === departmentId ? snapshot : undefined;
  if (!current?.failed && !current?.result?.events.length) return null;

  return <section className="directory-card community-upcoming-card" aria-label={translate("overview.upcomingDuties")}>
    <div className="directory-heading">
      <div><h2>{translate("overview.upcomingDuties")}</h2></div>
      <button className="button button-secondary" type="button" onClick={onOpenSchedule}>
        {translate("overview.openCalendar")} <ArrowRight size={14} />
      </button>
    </div>
    {current.failed && <p role="alert" className="community-empty">{translate("overview.upcomingDutiesUnavailable")}</p>}
    {current.result && <div className="community-upcoming-list">
      {current.result.events.map(event => <button className="community-upcoming-item community-upcoming-button" type="button"
        key={event.id} onClick={() => onOpenEvent(event.id)}>
        <span className="community-upcoming-date">{formatUserDate(event.eventDate)}</span>
        <div>
          <strong>{event.title}</strong>
          <small>{event.isAllDay ? translate("overview.allDay") : event.startTime + (event.endTime ? "–" + (event.endTime < event.startTime ? formatUserDate(staffingEndDate(event)) + " " : "") + event.endTime : "")}
            {event.location && " · " + event.location}</small>
          {event.positions.map((position, index) => <small key={index}>{position.name} · {
            position.responseStatus === "assigned"
              ? { en: "Assigned", de: "Eingeteilt", fr: "Affecté", it: "Assegnato" }[getActiveLanguage()]
              : translate(position.responseStatus === "accepted" ? "events.accepted" : "events.awaitingResponse")
          }</small>)}
        </div>
      </button>)}
    </div>}
    {current.result?.hasMore && <p className="community-empty">{translate("overview.moreUpcomingDuties")}</p>}
  </section>;
}
