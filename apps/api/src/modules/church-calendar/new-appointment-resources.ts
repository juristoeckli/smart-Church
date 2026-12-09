import type { PoolClient } from "pg";
import { appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import { calendarBookingWindow, cleanLocalDateTime, localDateTime, occurrenceStarts, wallDate, type Recurrence } from "../../calendar-occurrences.js";
import { canViewResource, hasResourceSchedulerCapacityGuard, lockResourceBookingPolicy, resourceManagerRequired } from "../../resource-booking-policy.js";
import { recordPendingResourceBookingRequest } from "../../resource-booking-notices.js";
import { insertBookingSeries, type ResourceSelection } from "../../resource-booking-series-write.js";
import { isServerModuleEnabled } from "../module-sdk.js";

export type CalendarCreatedBooking = { resourceId: string; bookingId: string; occurrenceStart: string; status: "requested" | "approved" };

export async function addResourcesToNewCalendarAppointment(client: PoolClient, options: {
  departmentId: string; calendarId: string; appointmentId: string; userId: string; canManageResources: boolean;
  startsAt: string; endsAt: string; authoredTimeZone?: string | null; allDay: boolean; privateTitle: boolean; title: string;
  selections: ResourceSelection[]; recurrence?: Recurrence | null;
  seriesAdjustments?: { excludedStarts: string[]; extraDates: Array<{ startsAt: string; endsAt: string }> };
}) {
  const { departmentId, calendarId, appointmentId, userId, canManageResources } = options;
  if (!isServerModuleEnabled("resource-scheduler")) return { status: 409, error: "Resource Scheduler is unavailable at this location." } as const;
  const site = (await client.query<{ time_zone: string; available: boolean; scope: "community" | "group" | "personal" }>(
    `SELECT site.time_zone,calendar.scope,
            ('resource-scheduler'=ANY(site.enabled_modules)
             AND to_regclass('public.resource_booking_series') IS NOT NULL
             AND to_regclass('public.resource_scheduler_settings') IS NOT NULL) AS available
       FROM departments site JOIN church_calendar_calendars calendar ON calendar.id=$2 AND calendar.department_id=site.id
      WHERE site.id=$1 AND calendar.archived_at IS NULL AND (calendar.scope<>'personal' OR calendar.owner_user_id=$3)
      FOR SHARE OF calendar`,
    [departmentId, calendarId, userId],
  )).rows[0];
  if (!site?.available || !await hasResourceSchedulerCapacityGuard(client)) {
    return { status: 409, error: "Resource Scheduler is unavailable at this location." } as const;
  }
  // The shared resource schedule can be read independently from the Calendar appointment.
  const purpose = options.privateTitle || site.scope === "personal" ? "Calendar booking" : options.title;
  const timeZone = canonicalTimeZone(site.time_zone);
  if (!timeZone) return { status: 409, error: "Configure a valid location time zone before booking." } as const;
  const authoredZone = options.authoredTimeZone ?? timeZone;
  const now = Date.now();
  const horizon = now + 366 * 86_400_000;
  const horizonDate = appointmentWallTime(horizon, authoredZone).slice(0, 10);
  const { recurrence } = options;
  const startDate = options.startsAt.slice(0, 10);
  if (recurrence && recurrence.frequency !== "manual" && !recurrence.endsOn && !recurrence.count) {
    return { status: 400, error: "Choose a repeat end date or count to reserve resources for the whole series." } as const;
  }
  const manualDates = recurrence?.frequency === "manual" ? [...(recurrence.dates ?? [])].sort() : null;
  const invalidDay = (date: string) => !cleanLocalDateTime(date + "T00:00:00");
  if ((recurrence?.endsOn && invalidDay(recurrence.endsOn)) || manualDates?.some(invalidDay)) {
    return { status: 400, error: "Choose valid repeat dates before booking resources." } as const;
  }
  const endByHorizon = recurrence?.endsOn && recurrence.endsOn <= horizonDate ? recurrence.endsOn : undefined;
  const through = manualDates?.at(-1) ?? endByHorizon ?? horizonDate;
  const excludedStarts = new Set(options.seriesAdjustments?.excludedStarts);
  const extraEnds = new Map(options.seriesAdjustments?.extraDates.map(({ startsAt, endsAt }) => [startsAt, endsAt]));
  // Keep a sentinel past the effective limit, even when every skipped occurrence appears in the expansion.
  const originals = recurrence ? occurrenceStarts(
    { starts_at: options.startsAt, recurrence }, startDate + "T00:00:00", through + "T23:59:59", 101 + excludedStarts.size,
  ).map(localDateTime) : [options.startsAt];
  const bookingStarts = [...originals, ...extraEnds.keys()].filter((original) => !excludedStarts.has(original)).sort();
  if (bookingStarts.length > 100 || bookingStarts.length * options.selections.length > 500) {
    return { status: 400, error: "Reserve up to 100 dates and 500 total resource bookings per appointment save." } as const;
  }
  if (!bookingStarts.length) return { status: 400, error: "There are no occurrences to reserve. Review the repeat dates." } as const;
  if (recurrence && !manualDates && !endByHorizon && (!recurrence.count || originals.length < recurrence.count)) {
    return { status: 400, error: "The full booking series must fit within the next twelve months." } as const;
  }
  const duration = wallDate(options.endsAt).getTime() - wallDate(options.startsAt).getTime();
  const occurrences: Array<{ original: string; authoredEnd: string; startsAt: Date; endsAt: Date; localDate: string; allDayDate?: string }> = [];
  for (const original of bookingStarts) {
    const extraEnd = extraEnds.get(original);
    const end = extraEnd ?? localDateTime(new Date(wallDate(original).getTime() + duration));
    const window = calendarBookingWindow(original, end, options.allDay, authoredZone);
    if (!window || (window.shifted && !options.allDay && (extraEnd || !recurrence || original === options.startsAt))) {
      return { status: 400, error: "Choose valid booking times for the appointment on " + original.slice(0, 10) + "." } as const;
    }
    const startsAt = new Date(window.startsAtUtc), endsAt = new Date(window.endsAtUtc);
    if (endsAt <= startsAt || startsAt.getTime() < now - 60_000 || startsAt.getTime() > horizon) {
      return { status: 400, error: "Every booking must start within the next twelve months and end after it starts." } as const;
    }
    const localDate = appointmentWallTime(startsAt.getTime(), timeZone).slice(0, 10);
    const siteDay = options.allDay ? calendarBookingWindow(localDate + "T00:00:00", localDate + "T00:00:00", true, timeZone) : null;
    const allDayDate = siteDay?.startsAtUtc === window.startsAtUtc && siteDay.endsAtUtc === window.endsAtUtc ? localDate : undefined;
    occurrences.push({ original, authoredEnd: end, startsAt, endsAt, localDate, allDayDate });
  }
  const selections = options.selections.map((selection) => ({ ...selection, resourceId: selection.resourceId.toLowerCase() }))
    .sort((left, right) => left.resourceId.localeCompare(right.resourceId));
  if (new Set(selections.map(({ resourceId }) => resourceId)).size !== selections.length) {
    return { status: 400, error: "Select each resource once. Use quantity to request multiple units." } as const;
  }

  const bookings: CalendarCreatedBooking[] = [];
  const conflicts: Array<{ resourceId: string; resourceName: string; startsAt: string; endsAt: string }> = [];
  for (const selection of selections) {
    const policy = await lockResourceBookingPolicy(client, departmentId, selection.resourceId);
    if (!policy?.active || !await canViewResource(client, departmentId, policy.visibility_group_id, userId, canManageResources)) {
      return { status: 404, error: "A selected resource is no longer available at this location." } as const;
    }
    if (policy.intake_only) return { status: 400, error: "Request intake resources from Resource Scheduler." } as const;
    if (policy.manager_booking_only && !canManageResources) return { status: 403, error: resourceManagerRequired } as const;
    const status = policy.requires_approval && !canManageResources ? "requested" : "approved";
    for (const { original, authoredEnd, startsAt, endsAt, localDate, allDayDate } of occurrences) {
      // Keep earlier successful attempts visible to the scheduler so overlapping draft
      // occurrences also count against capacity. The caller rolls back the whole save on conflict.
      await client.query("SAVEPOINT calendar_resource_attempt");
      try {
        const booking = await insertBookingSeries(client, {
          ...selection, departmentId, userId, purpose,
          startsAt, endsAt, timeZone, repeat: { frequency: "once" }, extraDates: [], excludedDates: [],
          instances: [{ startsAt, endsAt, localDate }], status, appointmentId, occurrenceStart: original, allDayDate,
        });
        bookings.push({ resourceId: selection.resourceId, bookingId: booking.bookingIds[0], occurrenceStart: original, status });
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? error.code : null;
        if (code !== "23P01" && code !== "23505") throw error;
        await client.query("ROLLBACK TO SAVEPOINT calendar_resource_attempt");
        conflicts.push({ resourceId: selection.resourceId, resourceName: policy.name, startsAt: original, endsAt: authoredEnd });
      }
      await client.query("RELEASE SAVEPOINT calendar_resource_attempt");
    }
  }
  if (conflicts.length) {
    const first = conflicts[0];
    const error = conflicts.length === 1
      ? first.resourceName + " on " + first.startsAt.slice(0, 10) + " conflicts with another reservation or exceeds available units. The appointment was not saved."
      : "Resources are unavailable for some of the selected occurrences. The appointment was not saved.";
    return { status: 409, error, conflicts } as const;
  }
  await recordPendingResourceBookingRequest(client, departmentId, userId,
    bookings.filter(({ status }) => status === "requested").map(({ bookingId }) => bookingId));
  return { bookings };
}
