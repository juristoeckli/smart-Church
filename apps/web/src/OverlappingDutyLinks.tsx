import type { ServiceEvent } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { visibleDutySlots } from "./staffing-directory";

export type DutyReference = { eventId: string; positionIndex: number; name: string };

export function OverlappingDutyLinks({ event, positionIndex, schedule, duties, onOpenSlot, allDay }: {
  event: ServiceEvent; positionIndex: number; schedule: readonly ServiceEvent[];
  duties?: DutyReference[]; onOpenSlot: (event: ServiceEvent, index: number) => void; allDay: string;
}) {
  if (event.cancelledAt || !Array.isArray(duties) || !duties.length) return null;
  const source = visibleDutySlots(event).find(slot => slot.roleNumber === positionIndex + 1);
  if (!source) return null;
  const seen = new Set<string>();
  return <>{duties.map(duty => {
    if (!duty || !Number.isSafeInteger(duty.positionIndex) || duty.positionIndex < 0 || duty.eventId === event.id) return null;
    const other = schedule.find(item => item.id === duty.eventId && !item.cancelledAt);
    if (!other) return null;
    const slot = visibleDutySlots(other).find(item => item.roleNumber === duty.positionIndex + 1);
    if (!slot || slot.contactId !== source.contactId || slot.role !== duty.name) return null;
    const key = other.id + ":" + duty.positionIndex;
    if (seen.has(key)) return null;
    seen.add(key);
    return <div key={key} className="overlapping-duty-link">
      <button type="button" className="button button-quiet" onClick={() => onOpenSlot(other, duty.positionIndex)}>
        {formatUserDate(other.eventDate)} {other.isAllDay ? allDay : other.startTime?.slice(0, 5)}
        {" · "}<span data-no-translate>{other.title} · {slot.role}</span> · #{slot.roleNumber}
      </button>
    </div>;
  })}</>;
}
