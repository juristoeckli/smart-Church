type SearchableAppointment = {
  title: string; displayTitle?: string; subtitle?: string; place?: string; calendarName?: string;
  tags: string[]; resourceBookings?: { name: string }[]; openRoles?: string[];
  myDuties?: { name: string; status: "pending" | "accepted" | "declined" }[];
};

export const dutyFilters = {
  all: "All appointments", open: "Open roles for me", mine: "My service assignments", pending: "My pending responses",
  accepted: "My accepted assignments", declined: "My declined assignments",
};
export type DutyFilter = keyof typeof dutyFilters;
export function dutyText(item: SearchableAppointment, filter: DutyFilter) {
  if (filter === "open") return item.openRoles?.join(" · ") ?? "";
  return item.myDuties?.filter(role => filter === "all" || filter === "mine" || role.status === filter)
    .map(role => role.name + " (" + role.status + ")").join(" · ") ?? "";
}

export function matchesAppointment(item: SearchableAppointment, query: string, filter: DutyFilter,
  tags: ReadonlyMap<string,{ name: string }>) {
  const term = query.trim().normalize("NFC").toLowerCase();
  const matches = (value?: string) => value?.normalize("NFC").toLowerCase().includes(term);
  return [item.title, item.displayTitle, item.subtitle, item.place, item.calendarName, dutyText(item,filter)].some(matches)
    || item.resourceBookings?.some(booking => matches(booking.name))
    || item.tags.some(tag => matches(tag) || matches(tags.get(tag.toLowerCase())?.name));
}
