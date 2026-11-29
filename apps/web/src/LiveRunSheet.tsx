import { useEffect, useMemo, useState } from "react";
import type { Contact, ServiceEvent } from "@smart-church/contracts";
import { effectiveServicePlanRoles, servicePlanContactNames, servicePlanResponsibilityText, servicePlanRoleAssignees } from "./service-plan-responsibility-ui";
import { LiveRunSheetSession } from "./LiveRunSheetSession";
import { scheduledRunSheetProgress, timedRunSheet } from "./live-run-sheet-schedule";

function servicePlanDetails(item: NonNullable<ServiceEvent["timePlan"]>[number], event: ServiceEvent, contacts: Contact[]) {
  const roles = effectiveServicePlanRoles(item);
  const people = [...new Set([...servicePlanRoleAssignees(item, event.positions ?? [], contacts), ...servicePlanContactNames(item, contacts)])];
  const text = servicePlanResponsibilityText(item, role => servicePlanRoleAssignees({ title: item.title, position: role }, event.positions ?? [], contacts));
  return roles.length || people.length || text ? <small> · {[roles.length ? `Roles: ${roles.join(", ")}` : "", people.length ? `People: ${people.join(", ")}` : "", text ?? ""].filter(Boolean).join(" · ")}</small> : null;
}

function localMinutesFromEventDate(clock: Intl.DateTimeFormat, date: Date, eventDate: string) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, value]));
  const local = Date.parse(parts.year + "-" + parts.month + "-" + parts.day + "T00:00:00Z");
  const serviceDay = Date.parse(eventDate + "T00:00:00Z");
  return (local - serviceDay) / 60_000 + Number(parts.hour) * 60 + Number(parts.minute);
}

function scheduledLabel(entry: ReturnType<typeof timedRunSheet>[number]) {
  if (!entry.derived) return entry.item.startTime ?? "";
  const offset = entry.relativeMinutes ?? 0;
  const signed = offset < 0 ? `−${Math.abs(offset)}` : `+${offset}`;
  const day = entry.dayOffset ? `${entry.dayOffset > 0 ? "+" : ""}${entry.dayOffset}d ` : "";
  return `${signed} min · ${day}${entry.scheduledTime ?? ""}`;
}

export function LiveRunSheet({ event, contacts, timeZone, departmentId, csrfToken, canManage }: {
  event: ServiceEvent; contacts: Contact[]; timeZone: string; departmentId: string; csrfToken: string; canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const rows = useMemo(() => timedRunSheet(event), [event]);
  const clock = useMemo(() => new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }), [timeZone]);

  useEffect(() => {
    if (!open) return;
    let timer: number;
    function update() {
      setNow(new Date());
      timer = window.setTimeout(update, 60_000 - Date.now() % 60_000);
    }
    update();
    return () => window.clearTimeout(timer);
  }, [open]);

  if ((!rows.length && !event.timePlan?.length) || event.cancelledAt) return null;
  const { current, next, minutesLeft } = scheduledRunSheetProgress(rows, localMinutesFromEventDate(clock, now, event.eventDate));
  return <details onToggle={(change) => setOpen(change.currentTarget.open)}>
    <summary>Live run sheet</summary>
    {open && <LiveRunSheetSession eventId={event.id} departmentId={departmentId} csrfToken={csrfToken}
      canManage={canManage && !event.importedFrom && Boolean(event.timePlan?.length)}>
      <p>Scheduled times · {timeZone}</p>
      <p role="status">{current ? <>Current item{current.derived && ` · ${scheduledLabel(current)}`} · <strong>{current.item.title}</strong>{servicePlanDetails(current.item, event, contacts)}</> : "No timed item is scheduled now."}</p>
      {current && <p>{minutesLeft} {minutesLeft === 1 ? "minute" : "minutes"} remaining</p>}
      {next ? <p>Next · {scheduledLabel(next)} · <strong>{next.item.title}</strong>{servicePlanDetails(next.item, event, contacts)}</p> : <p>No later timed item.</p>}
    </LiveRunSheetSession>}
  </details>;
}
