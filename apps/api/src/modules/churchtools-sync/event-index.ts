type EventPage = Record<string, any>;

// Some installations return the full date range. Only request a page number
// when ChurchTools explicitly reports pagination, keeping its original page size.
export async function readEventIndex<T extends EventPage>(
  path: string, read: (path: string) => Promise<EventPage>,
  rows: (payload: EventPage) => T[], idOf: (entry: T) => string,
): Promise<T[]> {
  const events: T[] = [];
  const seen = new Set<string>();
  let last = 1;
  let expected: number | undefined;
  const incomplete = () => new Error("ChurchTools returned an incomplete event list. Retry the sync.");
  for (let page = 1; page <= last; page++) {
    const payload = await read(page === 1 ? path : path + "&page=" + page);
    const meta = payload.meta?.pagination ?? payload.data?.meta?.pagination ?? payload.meta ?? {};
    const current = Number(meta.currentPage ?? meta.current_page ?? page);
    const total = meta.total ?? meta.totalCount;
    const size = Number(meta.perPage ?? meta.per_page ?? meta.limit);
    const reportedLast = meta.lastPage ?? meta.last_page ?? meta.totalPages
      ?? (total != null && Number.isInteger(size) && size > 0 ? Math.ceil(Number(total) / size) : undefined);
    if (current !== page) throw incomplete();
    if (total != null) {
      const count = Number(total);
      if (!Number.isSafeInteger(count) || count < 0 || count > 20000 || (expected !== undefined && count !== expected)) throw incomplete();
      expected = count;
    }
    if (reportedLast != null) {
      const count = Number(reportedLast) === 0 && !expected ? 1 : Number(reportedLast);
      if (!Number.isInteger(count) || count < 1 || count > 100 || (page !== 1 && count !== last)) throw incomplete();
      last = count;
    }
    const entries = rows(payload);
    if (last > 1 && !entries.length) throw incomplete();
    for (const entry of entries) {
      const id = idOf(entry);
      if (!id || seen.has(id) || seen.size >= 20000) throw incomplete();
      seen.add(id);
      events.push(entry);
    }
  }
  if (expected !== undefined && expected !== events.length) throw incomplete();
  return events;
}
