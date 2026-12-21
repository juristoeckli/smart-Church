import type { ServiceEvent } from "@smart-church/contracts";

export function rotationWindows(events: readonly ServiceEvent[]) {
  const groups = new Map<string, ServiceEvent[][]>();
  for (const event of [...events].sort((a, b) => a.eventDate.localeCompare(b.eventDate))) {
    const key = event.isAllDay ? "all" : [event.startTime, event.endTime].join("/");
    const batches = groups.get(key) ?? [];
    const batch = batches.at(-1);
    if (!batch || batch.length >= 53 || Date.parse(event.eventDate) - Date.parse(batch[0].eventDate) > 366 * 86400000)
      batches.push([event]);
    else batch.push(event);
    groups.set(key, batches);
  }
  return [...groups.values()].flat();
}

export async function rotationAbsences(events: readonly ServiceEvent[], people: string[], departmentId: string,
  csrfToken: string, signal: AbortSignal) {
  const absent = new Map<string, Set<string>>();
  let incomplete = false;
  for (const batch of rotationWindows(events)) {
    const first = batch[0];
    const dates = [...new Set(batch.map(event => event.eventDate))];
    for (let offset = 0; offset < people.length; offset += 40) {
      const contactIds = people.slice(offset, offset + 40);
      const response = await fetch("/api/events/series-availability", {
        method: "POST", signal, headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ dates, contactIds, allDay: Boolean(first.isAllDay),
          ...(!first.isAllDay && { startTime: first.startTime?.slice(0, 5), endTime: first.endTime?.slice(0, 5) || undefined }) }),
      });
      if (!response.ok) throw Error("Availability check failed");
      const result = await response.json() as { incomplete: boolean; conflicts: { date: string; contactId: string }[] };
      if (!Array.isArray(result?.conflicts) || typeof result.incomplete !== "boolean") throw Error("Invalid availability result");
      incomplete ||= result.incomplete;
      for (const { date, contactId } of result.conflicts) {
        if (!dates.includes(date) || !contactIds.includes(contactId)) throw Error("Unexpected availability result");
        const ids = absent.get(contactId) ?? new Set<string>();
        for (const item of batch) if (item.eventDate === date) ids.add(item.id);
        absent.set(contactId, ids);
      }
    }
  }
  return { absent, incomplete };
}
