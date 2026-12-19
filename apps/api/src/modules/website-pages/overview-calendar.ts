import type { PoolClient } from "pg";
import type { WebsiteOverviewSettings, WebsiteOverviewVisitorQuery } from "@smart-church/contracts";
import { readWebsiteCalendarAgenda } from "../church-calendar/website-calendar-public.js";
import { listWebsitePageCalendars, projectWebsitePageCalendar } from "./calendar-content.js";
import { resolveOverviewFilters } from "./overview-filters.js";

export async function readWebsiteCalendarOverview(
  client: PoolClient, departmentId: string, settings: WebsiteOverviewSettings, requested: WebsiteOverviewVisitorQuery,
) {
  if (settings.kind !== "calendar") return null;
  const source = (await listWebsitePageCalendars(client, departmentId)).find(choice => choice.id === settings.sourceId);
  if (!source) return null;
  const filters = resolveOverviewFilters(settings, {
    calendar: source.calendars, topic: source.topics.map(({ key, name }) => ({ id: key, name })),
  }, requested);
  if (!filters) return null;
  const { effective, choices, selected } = filters;
  const page = await readWebsiteCalendarAgenda(client, source.id, {}, {
    departmentId, displayLimit: settings.limit, requireApprovedFilters: true,
    calendarIds: effective.calendar, topicKeys: effective.topic, horizon: settings.horizon,
  });
  if (!page) return null;
  const content = projectWebsitePageCalendar(page, source.id, {
    calendar: effective.calendar?.length === 1 ? effective.calendar[0] : undefined,
    topic: effective.topic?.length === 1 ? effective.topic[0] : undefined,
  });
  return { kind: "calendar" as const, content, choices, selected };
}
