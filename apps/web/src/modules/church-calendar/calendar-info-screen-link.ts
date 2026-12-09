const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const route = new RegExp(`^#church-calendar-screen/(${uuid})/(${uuid})$`, "i");

export function calendarInfoScreenLinkFromHash(hash: string) {
  const match = route.exec(hash);
  return match ? { departmentId: match[1].toLowerCase(), screenId: match[2].toLowerCase() } : null;
}

export function calendarInfoScreenPath(departmentId: string, screenId: string) {
  const link = calendarInfoScreenLinkFromHash(`#church-calendar-screen/${departmentId}/${screenId}`);
  return link ? `/#church-calendar-screen/${link.departmentId}/${link.screenId}` : null;
}
