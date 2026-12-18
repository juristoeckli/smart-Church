import type { PoolClient } from "pg";
import { listWebsiteCalendarNativeContent, isWebsiteCalendarNativeContentSelectable, readWebsiteCalendarNativeDetail } from "../church-calendar/website-calendar-public.js";
import { listWebsiteGroupNativeContent, isWebsiteGroupNativeContentSelectable, readWebsiteGroupNativeDetail } from "../community/website-groups-public.js";
import { listWebsiteNewsNativeContent, isWebsiteNewsNativeContentSelectable, readWebsiteNewsNativeDetail } from "../community-feed/website-news-public.js";
import { readEnabledWebsiteDepartment } from "./published-page-reference.js";
import { nativePresentationContent, readPublishedNativePresentation } from "./native-content-presentation.js";
import { visibleWebsitePageContent } from "./model.js";
import type { WebsiteNativeContentKind, WebsiteNativeContentTarget } from "./native-content-path.js";

export type WebsiteNativeDetail = {
  title: string; subtitle: string; description: string;
  image?: { href: string; altText: string; credit: string; focalX: number; focalY: number; aiGenerated?: boolean } | null;
  links: { label: string; href: string }[];
  facts?: { label: string; value: string }[];
};
type Language = "en" | "de" | "fr" | "it";

export async function listWebsiteNativeContent(client: PoolClient, departmentId: string, family: string, q: string, offset: number) {
  if (family === "calendar") return listWebsiteCalendarNativeContent(client, departmentId, q, offset);
  if (family === "groups") return listWebsiteGroupNativeContent(client, departmentId, q, offset);
  return listWebsiteNewsNativeContent(client, departmentId, q, offset);
}

export async function isWebsiteNativeContentSelectable(client: PoolClient, departmentId: string, kind: WebsiteNativeContentKind, id: string) {
  if (kind === "calendar-imported" || kind === "calendar-manual") return isWebsiteCalendarNativeContentSelectable(client, departmentId, kind, id);
  if (kind === "group-linked" || kind === "group-manual") return isWebsiteGroupNativeContentSelectable(client, departmentId, kind, id);
  return isWebsiteNewsNativeContentSelectable(client, departmentId, kind, id);
}

async function readDetail(client: PoolClient, departmentId: string, target: WebsiteNativeContentTarget, language: Language): Promise<WebsiteNativeDetail | null> {
  const { sourceId, kind, id, occurrence } = target;
  if (kind === "calendar-imported" || kind === "calendar-manual") return readWebsiteCalendarNativeDetail(client, departmentId, sourceId, kind, id, occurrence, language);
  if (kind === "group-linked" || kind === "group-manual") return readWebsiteGroupNativeDetail(client, departmentId, sourceId, kind, id, language);
  return readWebsiteNewsNativeDetail(client, departmentId, sourceId, kind, id, language);
}

export async function readPublishedNativeContentReference(client: PoolClient, siteId: string, target: WebsiteNativeContentTarget, language: Language = "en", clock: "statement" | "transaction" = "transaction") {
  const departmentId = await readEnabledWebsiteDepartment(client, siteId);
  if (!departmentId) return null;
  const nativeDetail = await readDetail(client, departmentId, target, language);
  if (!nativeDetail) return null;
  const presentation = await readPublishedNativePresentation(client, departmentId, target.kind, target.id);
  const { rows: [time] } = await client.query<{ now: Date }>(clock === "statement" ? "SELECT statement_timestamp() AS now" : "SELECT transaction_timestamp() AS now");
  if (!time) return null;
  const content = visibleWebsitePageContent(nativePresentationContent(presentation, nativeDetail.title, nativeDetail.subtitle), time.now);
  const presentedDetail = presentation.description?.mode === "replace" ? { ...nativeDetail, description: "" } : nativeDetail;
  return { departmentId, now: time.now, content, nativeDetail: presentedDetail, slug: presentation.slug ?? null };
}
