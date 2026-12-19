const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const datePattern = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const originalPattern = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/i;

type CalendarAppointmentLinkInput = { departmentId: string; appointmentId: string; originalStartAt: string; date?: string };

function validateTarget({ departmentId, appointmentId, originalStartAt, date }: CalendarAppointmentLinkInput) {
  if (!uuidPattern.test(departmentId) || !uuidPattern.test(appointmentId) || !originalPattern.test(originalStartAt)) return null;
  const wallTime = originalStartAt.toUpperCase() + (originalStartAt.length === 16 ? ":00" : "");
  const original = new Date(wallTime + "Z");
  if (!Number.isFinite(original.getTime()) || original.toISOString().slice(0, 19) !== wallTime) return null;
  const destination = date ?? wallTime.slice(0, 10);
  if (!datePattern.test(destination)) return null;
  const midnight = new Date(destination + "T00:00:00Z");
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== destination) return null;
  return { departmentId: departmentId.toLowerCase(), appointmentId: appointmentId.toLowerCase(), originalStartAt: wallTime, date: destination };
}

export function calendarAppointmentLinkFromHash(hash: string) {
  const [route, departmentId, appointmentId, time, date, ...rest] = hash.split("/");
  if (route.toLowerCase() !== "#church-calendar" || !departmentId || !appointmentId || !time || rest.length) return null;
  try {
    return validateTarget({ departmentId, appointmentId, originalStartAt: decodeURIComponent(time), date });
  } catch {
    return null;
  }
}

export function calendarAppointmentLinkPath(input: CalendarAppointmentLinkInput) {
  const target = validateTarget(input);
  if (!target) return null;
  const { departmentId, appointmentId, originalStartAt, date } = target;
  return `/#church-calendar/${departmentId}/${appointmentId}/${encodeURIComponent(originalStartAt)}`
    + (date === originalStartAt.slice(0, 10) ? "" : `/${date}`);
}
