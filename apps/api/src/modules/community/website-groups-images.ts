import type { PoolClient } from "pg";
import {
  readWebsiteContentImageBytes, readWebsiteContentImageInfo, readWebsiteContentImageMetadata,
  removeWebsiteContentImage, saveWebsiteContentImage, websiteContentImageKey, type WebsiteContentImageMetadata,
} from "../../website-content-image.js";
import { publicWebsiteGroupSourceCte } from "./website-groups-source.js";
import { websiteManualGroupsCte } from "./website-groups-manual.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteGroupImageKind = "linked" | "manual";
export type WebsiteGroupImage = WebsiteContentImageMetadata & { href: string };
type Target = { id: string; manual: boolean };

const table = "community_website_group_images";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function groupKind(manual: boolean): WebsiteGroupImageKind { return manual ? "manual" : "linked"; }

export function websiteGroupImageTarget(kind: string, id: string): kind is WebsiteGroupImageKind {
  return (kind === "linked" || kind === "manual") && uuid.test(id);
}

async function eligibleImageOwner(client: Db, departmentId: string, kind: WebsiteGroupImageKind, id: string, published: boolean) {
  if (kind === "manual") {
    const result = published
      ? await client.query(`${await publicWebsiteGroupSourceCte(client)}, ${websiteManualGroupsCte}
           SELECT 1 FROM manual_website_groups WHERE id=$3`, [departmentId, null, id])
      : await client.query("SELECT 1 FROM community_website_manual_groups WHERE department_id=$1 AND id=$2", [departmentId, id]);
    return Boolean(result.rowCount);
  }
  const result = await client.query(`${await publicWebsiteGroupSourceCte(client)}
     SELECT 1 FROM public_website_groups source
     LEFT JOIN community_website_group_ids cached ON cached.department_id=$1 AND cached.group_id=source.id
     LEFT JOIN community_website_group_previews preview ON preview.department_id=$1 AND preview.group_id=source.id
     WHERE source.id=$3 AND ($4::boolean IS FALSE OR (cached.group_id IS NOT NULL AND NOT COALESCE(preview.hidden,false)))`, [departmentId, [id], id, published]);
  return Boolean(result.rowCount);
}

export async function websiteGroupImageAction(client: Db, departmentId: string, kind: WebsiteGroupImageKind, id: string,
  action: "read" | "save" | "remove" | "content", input?: unknown) {
  if (!await eligibleImageOwner(client, departmentId, kind, id, false)) return { status: 404, body: { error: "Website Group was not found." } };
  if (action === "save") return saveWebsiteContentImage(client, table, departmentId, kind, id, input);
  if (action === "remove") return removeWebsiteContentImage(client, table, departmentId, kind, id, input);
  if (action === "content") {
    const image = await readWebsiteContentImageBytes(client, table, departmentId, kind, id);
    return image ? { status: 200, body: image.content, contentType: image.contentType } : { status: 404, body: { error: "Website Group image was not found." } };
  }
  return { status: 200, body: await readWebsiteContentImageInfo(client, table, departmentId, kind, id) };
}

export async function readWebsiteGroupImages(client: Db, departmentId: string, pageId: string, targets: Target[]) {
  const images = await readWebsiteContentImageMetadata(client, table, departmentId,
    targets.map(target => ({ kind: groupKind(target.manual), id: target.id })));
  const result = new Map<string, WebsiteGroupImage>();
  for (const target of targets) {
    const kind = groupKind(target.manual);
    const key = websiteContentImageKey(kind, target.id);
    const image = images.get(key);
    if (image) result.set(key, { ...image, href: "/api/public/community/website-groups/" + pageId + "/images/" + kind + "/" + target.id });
  }
  return result;
}

export function websiteGroupImage(images: Map<string, WebsiteGroupImage>, group: Target) {
  return images.get(websiteContentImageKey(groupKind(group.manual), group.id));
}

export async function readPublishedWebsiteGroupImage(client: Db, departmentId: string, kind: WebsiteGroupImageKind, id: string) {
  if (!await eligibleImageOwner(client, departmentId, kind, id, true)) return null;
  return readWebsiteContentImageBytes(client, table, departmentId, kind, id);
}
