import type { PoolClient } from "pg";
import type { WebsiteOverviewChoices, WebsiteOverviewSettings, WebsiteOverviewVisitorQuery } from "@smart-church/contracts";
import { listWebsitePageCalendars } from "./calendar-content.js";
import { listWebsitePageGroupsDirectories } from "./groups-content.js";
import { listWebsitePageNews } from "./news-content.js";
import { overviewSelectionsApproved } from "./overview-filters.js";
import { readWebsiteCalendarOverview } from "./overview-calendar.js";
import { readWebsiteGroupsOverview, readWebsiteNewsOverview } from "./overview-groups-news.js";
import { readWebsitePageImageMetadata } from "./image-library.js";

export async function readOverviewSourceChoices(client: PoolClient, departmentId: string, settings: WebsiteOverviewSettings): Promise<WebsiteOverviewChoices | null> {
  if (settings.kind === "calendar") {
    const source = (await listWebsitePageCalendars(client, departmentId)).find(row => row.id === settings.sourceId);
    return source ? { calendar: source.calendars, topic: source.topics.map(topic => ({ id: topic.key, name: topic.name })) } : null;
  }
  if (settings.kind === "groups") {
    const source = (await listWebsitePageGroupsDirectories(client, departmentId)).find(row => row.id === settings.sourceId);
    return source ? { category: source.categories, target: source.targetGroups, age: source.ageGroups } : null;
  }
  const source = (await listWebsitePageNews(client, departmentId)).find(row => row.id === settings.sourceId);
  return source ? { group: source.groups, topic: source.topics } : null;
}

export async function isWebsiteOverviewSelectable(client: PoolClient, departmentId: string, settings: WebsiteOverviewSettings) {
  const choices = await readOverviewSourceChoices(client, departmentId, settings);
  return choices !== null && overviewSelectionsApproved(settings, choices);
}

export async function readWebsiteOverview(
  client: PoolClient, departmentId: string, settings: WebsiteOverviewSettings, requested: WebsiteOverviewVisitorQuery = {},
) {
  const result = settings.kind === "calendar" ? await readWebsiteCalendarOverview(client, departmentId, settings, requested)
    : settings.kind === "groups" ? await readWebsiteGroupsOverview(client, departmentId, settings, requested)
    : await readWebsiteNewsOverview(client, departmentId, settings, requested);
  if (!result) return null;
  const id = settings.showImages && settings.placeholderImageId;
  const image = id ? (await readWebsitePageImageMetadata(client, departmentId, [id])).get(id) : null;
  return { ...result, placeholder: image && id ? { ...image, id } : null };
}

export type WebsiteOverviewContent = NonNullable<Awaited<ReturnType<typeof readWebsiteOverview>>>;
