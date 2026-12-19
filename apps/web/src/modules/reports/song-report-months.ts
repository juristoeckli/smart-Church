export function songReportMonths(timeZone: string, language: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric" }).formatToParts(now);
  const year = Number(parts.find(part => part.type === "year")?.value);
  const month = Number(parts.find(part => part.type === "month")?.value);
  const formatter = new Intl.DateTimeFormat(language, { timeZone: "UTC", year: "numeric", month: "long" });
  return [0, 1, 2].map(offset => {
    const first = new Date(Date.UTC(year, month - 1 - offset, 1));
    const last = new Date(Date.UTC(year, month - offset, 0));
    return { label: formatter.format(first), from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
  });
}
