import { createHash } from "node:crypto";
import { calendarAppointmentLinkPath, safeEventDescriptionLink } from "@smart-church/contracts";
import { foldIcsLine, icsEscape } from "../../calendar-feed-format.js";
import { appointmentWallTime } from "../../calendar-time.js";

type MeetingCalendarInput = {
  departmentId: string;
  appointmentId: string;
  originalStartAt: string;
  localDate: string;
  timeZone: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  title: string;
  description: string;
  place: string;
  website: string;
  invitedAt: Date;
  webOrigin?: string | null;
};

function calendarText(value: string, maximum: number) {
  return Array.from(value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim()).slice(0, maximum).join("");
}

function meetingAppointmentUrl(input: MeetingCalendarInput) {
  const configured = input.webOrigin?.trim() ?? "";
  if (configured.length > 2_048) return null;
  const safe = safeEventDescriptionLink(configured);
  if (!safe) return null;
  const origin = new URL(safe);
  if (origin.pathname !== "/" || origin.search || origin.hash) return null;
  const path = calendarAppointmentLinkPath({
    departmentId: input.departmentId, appointmentId: input.appointmentId, originalStartAt: input.originalStartAt, date: input.localDate,
  });
  return path ? origin.origin + path : null;
}

export function meetingRequestCalendar(input: MeetingCalendarInput) {
  const instant = (time: Date | string) => new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = (time: string) => appointmentWallTime(Date.parse(time), input.timeZone).slice(0, 10).replaceAll("-", "");
  const appointmentUrl = meetingAppointmentUrl(input);
  const website = input.website.length <= 1_000 ? safeEventDescriptionLink(input.website.trim()) : null;
  const title = calendarText(input.title, 160) || "Calendar meeting";
  const description = [calendarText(input.description, 8_000), website].filter(Boolean).join("\n\n");
  const place = calendarText(input.place, 200);
  const uid = createHash("sha256").update(input.appointmentId.toLowerCase() + "/" + input.originalStartAt).digest("hex") + "@smart-church.invalid";
  const lines = [
    "BEGIN:VCALENDAR", "PRODID:-//Smart-Church//Calendar Meeting//EN", "VERSION:2.0", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + instant(input.invitedAt),
    input.allDay ? "DTSTART;VALUE=DATE:" + date(input.startsAt) : "DTSTART:" + instant(input.startsAt),
    input.allDay ? "DTEND;VALUE=DATE:" + date(input.endsAt) : "DTEND:" + instant(input.endsAt),
    "SUMMARY:" + icsEscape(title),
    ...(description ? ["DESCRIPTION:" + icsEscape(description)] : []),
    ...(place ? ["LOCATION:" + icsEscape(place)] : []),
    ...(appointmentUrl ? ["URL:" + appointmentUrl] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  const content = Buffer.from(lines.map(foldIcsLine).join("\r\n") + "\r\n", "utf8");
  if (content.length > 64 * 1024) throw new Error("The Calendar meeting file is too large.");
  return { appointmentUrl, attachment: { filename: "calendar-meeting.ics", contentType: "text/calendar; charset=UTF-8", content } };
}
