import { websiteOverviewAxes, type WebsiteOverviewAxis, type WebsiteOverviewChoices, type WebsiteOverviewFilters,
  type WebsiteOverviewSettings, type WebsiteOverviewVisitorQuery } from "@smart-church/contracts";

export function resolveOverviewFilters(
  settings: WebsiteOverviewSettings, available: WebsiteOverviewChoices, requested: WebsiteOverviewVisitorQuery,
): { effective: WebsiteOverviewFilters; choices: WebsiteOverviewChoices; selected: WebsiteOverviewVisitorQuery } | null {
  const axes = websiteOverviewAxes[settings.kind];
  if (Object.keys(requested).some(axis => !axes.includes(axis as WebsiteOverviewAxis))) return null;
  const effective: WebsiteOverviewFilters = {}, choices: WebsiteOverviewChoices = {}, selected: WebsiteOverviewVisitorQuery = {};
  for (const axis of axes) {
    const current = available[axis] ?? [];
    const allowed = new Set(current.map(choice => choice.id));
    const authored = settings.preselection[axis] ?? [];
    const restricted = authored.filter(id => allowed.has(id));
    if (authored.length) {
      // A removed approval must never widen the published preselection.
      if (!restricted.length) return null;
      effective[axis] = restricted;
    }
    const visitor = new Set(settings.visitorFilters[axis] ?? []);
    if (visitor.size) {
      choices[axis] = current.filter(choice => visitor.has(choice.id) && (!restricted.length || restricted.includes(choice.id)));
    }
    const filter = requested[axis];
    if (filter !== undefined) {
      if (!choices[axis]?.some(choice => choice.id === filter)) return null;
      selected[axis] = filter;
      effective[axis] = [filter];
    }
  }
  return { effective, choices, selected };
}

export function overviewSelectionsApproved(settings: WebsiteOverviewSettings, available: WebsiteOverviewChoices) {
  return websiteOverviewAxes[settings.kind].every(axis => {
    const approved = new Set((available[axis] ?? []).map(choice => choice.id));
    return [...(settings.preselection[axis] ?? []), ...(settings.visitorFilters[axis] ?? [])].every(id => approved.has(id));
  });
}

/** Accept only named overview filter values. Exact source membership is verified while reading the publication. */
export function normalizeOverviewVisitorQuery(value: unknown): WebsiteOverviewVisitorQuery | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const query: WebsiteOverviewVisitorQuery = {};
  const axes = new Set(Object.values(websiteOverviewAxes).flat());
  for (const [axis, raw] of Object.entries(value)) {
    if (!axes.has(axis as WebsiteOverviewAxis) || typeof raw !== "string" || raw.length > 120 || /[\p{Cc}\p{Cs}]/u.test(raw)) return null;
    const selected = raw.trim().toLowerCase();
    if (selected) query[axis as WebsiteOverviewAxis] = selected;
  }
  return query;
}
