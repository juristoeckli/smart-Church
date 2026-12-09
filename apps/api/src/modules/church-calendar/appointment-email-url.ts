import { calendarAppointmentLinkPath, safeEventDescriptionLink } from "@smart-church/contracts";

export function calendarAppointmentEmailUrl(
  target: Parameters<typeof calendarAppointmentLinkPath>[0], webOrigin?: string | null,
) {
  const configured = webOrigin?.trim() ?? "";
  if (configured.length > 2_048) return null;
  const safe = safeEventDescriptionLink(configured);
  if (!safe) return null;
  const origin = new URL(safe);
  if (origin.pathname !== "/" || origin.search || origin.hash) return null;
  const path = calendarAppointmentLinkPath(target);
  return path ? origin.origin + path : null;
}
