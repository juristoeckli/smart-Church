import type { PoolClient } from "pg";
import type { WebsiteOverviewSettings, WebsiteOverviewVisitorQuery } from "@smart-church/contracts";
import { readWebsiteGroupsDirectorySlice } from "../community/website-groups-public.js";
import { readWebsiteNewsForBlock } from "../community-feed/website-news-public.js";
import { listWebsitePageGroupsDirectories } from "./groups-content.js";
import { listWebsitePageNews, projectWebsitePageNews } from "./news-content.js";
import { resolveOverviewFilters } from "./overview-filters.js";

function singleValue(values: string[] | undefined) {
  return values?.length === 1 ? values[0] : undefined;
}

/** Read the same native directory as the standalone website, restricted by the composed overview selection. */
export async function readWebsiteGroupsOverview(
  client: PoolClient, departmentId: string, settings: WebsiteOverviewSettings, requested: WebsiteOverviewVisitorQuery,
) {
  if (settings.kind !== "groups") return null;
  const source = (await listWebsitePageGroupsDirectories(client, departmentId)).find(choice => choice.id === settings.sourceId);
  if (!source) return null;
  const filters = resolveOverviewFilters(settings, { category: source.categories, target: source.targetGroups, age: source.ageGroups }, requested);
  if (!filters) return null;
  const { effective, choices, selected } = filters;
  const content = await readWebsiteGroupsDirectorySlice(client, departmentId, source.id, {
    category: singleValue(effective.category), target: singleValue(effective.target), age: singleValue(effective.age),
  }, settings.limit, { category: effective.category, target: effective.target, age: effective.age });
  return content ? { kind: "groups" as const, content, choices, selected } : null;
}

/** Use the live source approvals, current article eligibility and public standalone article links. */
export async function readWebsiteNewsOverview(
  client: PoolClient, departmentId: string, settings: WebsiteOverviewSettings, requested: WebsiteOverviewVisitorQuery,
) {
  if (settings.kind !== "news") return null;
  const source = (await listWebsitePageNews(client, departmentId)).find(choice => choice.id === settings.sourceId);
  if (!source) return null;
  const filters = resolveOverviewFilters(settings, { group: source.groups, topic: source.topics }, requested);
  if (!filters) return null;
  const { effective, choices, selected } = filters;
  const items = await readWebsiteNewsForBlock(client, departmentId, source.id, {
    groupId: singleValue(effective.group), topicId: singleValue(effective.topic),
    groupIds: effective.group, topicIds: effective.topic, limit: settings.limit, allowEmpty: true,
  });
  return items ? { kind: "news" as const, content: projectWebsitePageNews(source.id, items), choices, selected } : null;
}
