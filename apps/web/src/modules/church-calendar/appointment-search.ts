type SearchableAppointment = {
  title: string; displayTitle?: string; subtitle?: string; place?: string; calendarName?: string;
  tags: string[]; resourceBookings?: { name: string }[]; openRoles?: string[];
  myDuties?: { name: string; status: "pending" | "accepted" | "declined" | "assigned" }[];
};

export type DutyFilter = keyof typeof import("./duty-labels").dutyLabels.en.filters;
type StatusLabels = Record<"pending" | "accepted" | "declined" | "assigned", string>;
export function dutyText(item: SearchableAppointment, filter: DutyFilter, labels?: StatusLabels) {
  if (filter === "open") return item.openRoles?.join(" · ") ?? "";
  return item.myDuties?.filter(role => filter === "all" || filter === "mine" || role.status === filter)
    .map(role => role.name + " (" + (labels?.[role.status] ?? role.status) + ")").join(" · ") ?? "";
}

export function matchesAppointment(item: SearchableAppointment, query: string, filter: DutyFilter,
  tags: ReadonlyMap<string,{ name: string }>, labels?: StatusLabels) {
  const term = query.trim().normalize("NFC").toLowerCase();
  const matches = (value?: string) => value?.normalize("NFC").toLowerCase().includes(term);
  return [item.title, item.displayTitle, item.subtitle, item.place, item.calendarName, dutyText(item,filter,labels)].some(matches)
    || item.resourceBookings?.some(booking => matches(booking.name))
    || item.tags.some(tag => matches(tag) || matches(tags.get(tag.toLowerCase())?.name));
}
