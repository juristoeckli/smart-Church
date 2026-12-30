import { createHash, randomUUID } from "node:crypto";
import type { ServiceEventTemplateDefaults } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { churchToolsAgendaSourceId, normalizeChurchToolsAgenda, resolveChurchToolsAgendaSongs } from "./event-agenda.js";
import { churchToolsEventResponsibleIds, hasChurchToolsEventResponsibles } from "./event-responsibles.js";
import { churchToolsTemplateCalendarKey, reviewChurchToolsTemplateCalendars, ServiceTemplateReviewError,
  type TemplateCalendarMapping } from "./service-template-calendars.js";

import { resolveChurchToolsTemplateStaffingPositions, reviewChurchToolsTemplateStaffing,
  type TemplateStaffingRoleMapping, type TemplateStaffingSourceSlot } from "./service-template-staffing.js";

export { ServiceTemplateReviewError, type TemplateCalendarMapping } from "./service-template-calendars.js";

export type ChurchToolsTemplateKind = "event" | "agenda";
type Db = Pick<PoolClient, "query">;
type Scope = { departmentId: string; instanceUrl: string; kind: ChurchToolsTemplateKind };
type Raw = Record<string, unknown>;
type CatalogPosition = { name: string; category?: string };
function catalogPosition(row: Raw): CatalogPosition {
  const group = object(row.serviceGroup) ?? object(row.service_group);
  const category = [row.serviceGroupName, row.service_group_name, group?.name, group?.title].map(text).find(Boolean)?.slice(0, 80);
  return { name: text(row.name) || text(row.title), ...(category ? { category } : {}) };
}

type Template = { sourceId: string; name: string; description: string; positions: CatalogPosition[];
  sourceItems: ReturnType<typeof normalizeChurchToolsAgenda>["items"]; omitted: string[]; blocked: string[];
  eventDefaults?: ServiceEventTemplateDefaults; sourceAdminIds?: string[]; sourceCalendarId?: string;
  sourceStaffingSlots?: TemplateStaffingSourceSlot[];
  unsupportedTime?: boolean; unsupportedAdministrators?: boolean };
const object = (value: unknown): Raw | null => value && typeof value === "object" && !Array.isArray(value) ? value as Raw : null;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const plain = (value: unknown) => text(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const nameKey = (value: string) => value.toLowerCase();
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// Preserve the original page size and require evidence of completeness before review.
export async function loadTemplateCatalog(endpoint: "eventtemplates" | "agendatemplates" | "services" | "servicegroups",
  read: (path: string) => Promise<Raw>) {
  const maximum = endpoint === "services" || endpoint === "servicegroups" ? 1000 : 100;
  const error = () => new Error("ChurchTools returned an incomplete or inconsistent " + endpoint + " catalog.");
  const data: unknown[] = [];
  let expected: number | undefined;
  let pages: number | undefined;
  for (let page = 1; page <= maximum; page++) {
    const payload = await read(page === 1 ? endpoint : endpoint + "?page=" + page);
    const meta = object(payload.meta);
    const info = object(meta?.pagination) ?? meta;
    const entries = payload.data;
    if (!Array.isArray(entries) || !meta || !info || data.length + entries.length > maximum) throw error();
    const total = info.total ?? info.totalCount ?? info.total_count;
    const size = Number(info.perPage ?? info.per_page ?? info.limit);
    const last = info.lastPage ?? info.last_page ?? info.totalPages ?? info.total_pages;
    if (Number(info.currentPage ?? info.current_page ?? page) !== page) throw error();
    if (total != null) {
      const count = Number(total);
      if (!Number.isSafeInteger(count) || count < 0 || count > maximum || (expected !== undefined && expected !== count)) throw error();
      expected = count;
    }
    if (last != null) {
      const count = Number(last) === 0 && !entries.length ? 1 : Number(last);
      if (!Number.isSafeInteger(count) || count < page || count > maximum || (pages !== undefined && pages !== count)) throw error();
      pages = count;
    }
    if (expected === undefined && pages === undefined) {
      // Legacy unpaged endpoints use meta.count as the sole completeness check.
      if (meta.count !== entries.length || (Number.isSafeInteger(size) && size > 0 && entries.length >= size)) throw error();
    } else if (meta.count != null && meta.count !== entries.length && meta.count !== expected) throw error();
    data.push(...entries);
    const done = pages !== undefined ? page === pages : expected === undefined || data.length >= expected;
    if (done) {
      if (expected !== undefined && expected !== data.length) throw error();
      return { data, meta: { count: data.length } };
    }
    if (!entries.length || (expected !== undefined && data.length >= expected)) throw error();
  }
  throw error();
}

function readItems(payload: unknown, limit: number, label: string) {
  const data = object(payload);
  const rows = data?.data;
  if (!Array.isArray(rows) || rows.length > limit || object(data?.meta)?.count !== rows.length) {
    throw new Error(`ChurchTools did not return a complete list of up to ${limit} ${label}.`);
  }
  const seen = new Set<string>();
  return rows.map((raw) => {
    const row = object(raw);
    const id = churchToolsAgendaSourceId(row?.id);
    if (!row || !id || seen.has(id)) throw new Error(`ChurchTools returned an invalid or duplicate ID for ${label}.`);
    seen.add(id);
    return { id, row };
  });
}

function missingTeam(row: Raw) {
  const group = object(row.serviceGroup) ?? object(row.service_group);
  return !catalogPosition(row).category && churchToolsAgendaSourceId(row.serviceGroupId ?? row.service_group_id ?? group?.id);
}

export async function loadTemplateRoles(read: (path: string) => Promise<Raw>, optionalGroupError: (error: unknown) => boolean) {
  const services = await loadTemplateCatalog("services", read);
  const roles = readItems(services, 1000, "service roles").map(({ row }) => {
    const missing = missingTeam(row);

    return { row, missing };
  });
  if (!roles.some(role => role.missing)) return services;
  try {
    const groups = await loadTemplateCatalog("servicegroups", read);
    const names = new Map(readItems(groups, 1000, "service groups").map(({ id, row }) =>
      [id, text(row.name) || text(row.title)]));
    return { ...services, data: roles.map(({ row, missing }) =>
      missing && names.get(missing) ? { ...row, serviceGroupName: names.get(missing) } : row) };
  } catch (error) {
    if (!optionalGroupError(error)) throw error;
    return services;
  }
}

function eventDefaults(row: Raw, roles: Map<string, CatalogPosition>, template: Template) {
  const roleRows = row.services;
  const sourceSlots: TemplateStaffingSourceSlot[] = [];
  let count = 0;
  const seen = new Set<string>();
  if (!Array.isArray(roleRows)) template.blocked.push("invalid_service_roles");
  else {
    for (const value of roleRows) {
      const role = object(value);
      const serviceId = churchToolsAgendaSourceId(role?.serviceId ?? role?.service_id);
      if (role?.service_id != null && churchToolsAgendaSourceId(role.service_id) !== serviceId) {
        template.blocked.push("invalid_service_roles");
        break;
      }
      const slots = role?.count;
      if (!serviceId || seen.has(serviceId) || typeof slots !== "number" || !Number.isSafeInteger(slots) || slots < 0) {
        template.blocked.push("invalid_service_roles");
        break;
      }
      seen.add(serviceId);
      count += slots;
      const { name = "", category } = roles.get(serviceId) ?? {};
      if (slots) sourceSlots.push({ sourceServiceId: serviceId, sourceName: name, ...(category ? { category } : {}), count: slots });
      if (slots && (!name || name.length > 80)) template.omitted.push("unavailable_role_names");
      else if (name && count <= 40) template.positions.push(...Array.from({ length: slots }, () => ({ name, ...(category ? { category } : {}) })));
    }
  }
  if (sourceSlots.length) template.sourceStaffingSlots = sourceSlots;
  if (count > 40) template.blocked.push("too_many_volunteer_slots");
  template.description = plain(row.description);
  if (template.description.length > 1000) {
    template.description = template.description.slice(0, 1000);
    template.omitted.push("description_shortened");
  }
  if (row.eventName != null) template.omitted.push("default_event_title");
  if (row.calendarId != null) template.omitted.push("default_calendar");
  if (row.hour != null || row.minute != null || Number(row.durationInSeconds) > 0) template.omitted.push("default_event_time_and_duration");
  const adminIds = churchToolsEventResponsibleIds(row);
  if (adminIds?.length) template.omitted.push("default_event_administrators");
  if (row.facts && typeof row.facts === "object" && Object.keys(row.facts).length) template.omitted.push("default_event_facts");

  const defaults: ServiceEventTemplateDefaults = {};
  const title = text(row.eventName);
  if (title && Array.from(title).length <= 160 && !title.includes("\0")) defaults.title = title;
  const { hour, minute, durationInSeconds } = row;
  const hasDuration = durationInSeconds != null && durationInSeconds !== 0;
  if (typeof hour === "number" && Number.isInteger(hour) && hour >= 0 && hour < 24 &&
      typeof minute === "number" && Number.isInteger(minute) && minute >= 0 && minute < 60) {
    const start = hour * 60 + minute;
    defaults.startTime = clock(start);
    if (typeof durationInSeconds === "number" && Number.isInteger(durationInSeconds) && durationInSeconds > 0 && durationInSeconds % 60 === 0) {
      const end = start + durationInSeconds / 60;
      if (durationInSeconds < 86400) defaults.endTime = clock(end % (24 * 60));
    }
  }
  if ((hour != null || minute != null || hasDuration) && (!defaults.startTime || hasDuration && !defaults.endTime)) template.unsupportedTime = true;
  if (Object.keys(defaults).length) template.eventDefaults = defaults;

  if (adminIds?.length && adminIds.length <= 20) template.sourceAdminIds = adminIds;
  if (hasChurchToolsEventResponsibles(row) && (!adminIds || adminIds.length > 20)) template.unsupportedAdministrators = true;
}

function agendaDefaults(row: Raw, template: Template, roles: Map<string, CatalogPosition>) {
  if (!Array.isArray(row.items) || row.items.length > 100) {
    template.blocked.push("invalid_or_oversized_agenda");
    return;
  }
  if (row.items.some((value) => {
    const item = object(value);
    const times = item?.startTimes;
    return item?.start != null || (times != null && (typeof times !== "object" || Object.keys(times).length > 0));
  })) {
    template.blocked.push("instance_agenda_has_occurrence_times");
    return;
  }
  const items = row.items.map((value) => {
    const item = object(value);
    if (!item) return value;
    if (text(item.title).length > 160 || plain(item.note).length > 500) template.omitted.push("agenda_text_shortened");
    if (item.type !== "header" && item.duration != null && (!Number.isSafeInteger(item.duration)
      || Number(item.duration) < 0 || Number(item.duration) > 86_400 || Number(item.duration) % 60 !== 0)) {
      template.omitted.push("unsupported_agenda_duration");
      return { ...item, duration: null };
    }
    return item;
  });
  // Agenda templates have no service counts. Only a unique catalog match can supply a slot.
  const unique = new Map<string, string | null>();
  for (const { name } of roles.values()) {
    const key = nameKey(name.normalize("NFC"));
    unique.set(key, unique.has(key) ? null : name);
  }
  const names = [...unique.values()].filter((name): name is string => !!name && name.length <= 80);
  const agenda = normalizeChurchToolsAgenda({ data: { items, eventStartPosition: row.eventStartPosition } }, "", "UTC", names);
  const used = new Set(agenda.items.flatMap(({ plan }) => plan.responsiblePositions ?? []));
  if (used.size > 40) template.blocked.push("too_many_volunteer_slots");
  if (used.size) {
    template.sourceStaffingSlots = [...roles].flatMap(([sourceServiceId, { name: sourceName, category }]) =>
      used.has(sourceName) ? [{ sourceServiceId, sourceName, ...(category ? { category } : {}), count: 1 }] : []);
    const byName = new Map([...roles.values()].map(position => [position.name, position]));
    template.positions = [...used].map(name => byName.get(name) ?? { name });
  }
  template.sourceItems = agenda.items;
  if (agenda.unsupported) template.omitted.push("unsupported_agenda_items");
  template.omitted.push(...agenda.unmappedFields);
  if (Number(row.eventStartPosition) > 0 && !agenda.items.some(({ plan }) => plan.timing === "before-service")) template.omitted.push("before_event_anchor");
  if (row.calendarId != null) template.omitted.push("default_calendar");
  if (text(row.series)) template.omitted.push("source_series_label");
}

export function readChurchToolsServiceTemplates(kind: ChurchToolsTemplateKind, payload: unknown, rolesPayload?: unknown) {
  const missingTeams = new Set<string>();
  const roles = new Map(kind === "event" || rolesPayload !== undefined
    ? readItems(rolesPayload, 1000, "service roles").map(({ id, row }) => {
      if (missingTeam(row)) missingTeams.add(id);
      return [id, catalogPosition(row)] as const;
    })
    : []);
  return readItems(payload, 100, "templates").map(({ id, row }) => {
    const name = text(kind === "event" ? row.templateName : row.name);
    const template: Template = { sourceId: id, name: name.slice(0, 160), description: "", positions: [], sourceItems: [], omitted: [], blocked: [] };
    template.sourceCalendarId = churchToolsAgendaSourceId(row.calendarId) ?? undefined;
    if (!name || name.length > 160) template.blocked.push("invalid_template_name");
    if (kind === "event") eventDefaults(row, roles, template);
    else agendaDefaults(row, template, roles);
    for (const slot of template.sourceStaffingSlots ?? []) {
      if (missingTeams.has(slot.sourceServiceId)) slot.missingTeam = true;
    }
    if (!template.positions.length && !template.sourceItems.length && !template.description) template.blocked.push("nothing_importable");
    return { ...template, omitted: [...new Set(template.omitted)], blocked: [...new Set(template.blocked)] };
  });
}

export async function reviewChurchToolsServiceTemplates(db: Db, scope: Scope, templates: Template[], lock = false,
  calendarMappings: readonly TemplateCalendarMapping[] = [], staffingRoleMappings: readonly TemplateStaffingRoleMapping[] = []) {
  const calendars = await reviewChurchToolsTemplateCalendars(db, scope,
    templates.flatMap(template => template.sourceCalendarId ? [template.sourceCalendarId] : []), calendarMappings, lock);
  const staffing = await reviewChurchToolsTemplateStaffing(db, scope,
    templates.flatMap(template => (template.sourceStaffingSlots ?? []).map(slot => slot.sourceServiceId)), staffingRoleMappings, lock);
  if (lock) await db.query("LOCK TABLE service_plan_templates IN SHARE ROW EXCLUSIVE MODE");
  const [local, links] = await Promise.all([
    db.query<{ id: string; name: string }>("SELECT id,name FROM service_plan_templates WHERE department_id=$1", [scope.departmentId]),
    db.query<{ source_id: string; source_hash: string; template_id: string; active: boolean }>(`SELECT receipt.source_id,receipt.source_hash,receipt.template_id,target.active
      FROM churchtools_migration_service_templates receipt JOIN service_plan_templates target ON target.id=receipt.template_id AND target.department_id=receipt.department_id
      WHERE receipt.department_id=$1 AND receipt.instance_url=$2 AND receipt.kind=$3`, [scope.departmentId, scope.instanceUrl, scope.kind]),
  ]);
  const localNames = new Set(local.rows.map(({ name }) => nameKey(name)));
  const mapped = new Map(links.rows.map((link) => [link.source_id, link]));
  const names = new Map<string, number>();
  for (const template of templates) names.set(nameKey(template.name), (names.get(nameKey(template.name)) ?? 0) + 1);
  if (lock && templates.some(({ sourceItems }) => sourceItems.length)) {
    await db.query("LOCK TABLE worship_songs,worship_song_arrangements,churchtools_migration_links IN SHARE MODE");
  }
  const adminIds = [...new Set(templates.flatMap(({ sourceAdminIds }) => sourceAdminIds ?? []))];
  const mappedAdmins = new Map(adminIds.length ? (await db.query<{ source_person_id: string; id: string }>(
    `SELECT proof.source_person_id, contact.id FROM churchtools_migration_person_provenance proof
     JOIN contacts contact ON contact.department_id=proof.department_id AND contact.id=proof.contact_id AND contact.archived_at IS NULL
     WHERE proof.department_id=$1 AND proof.instance_url=$2 AND proof.source_person_id=ANY($3::text[])
     ORDER BY contact.id ${lock ? "FOR SHARE OF contact,proof" : ""}`, [scope.departmentId, scope.instanceUrl, adminIds],
  )).rows.map(row => [row.source_person_id, row.id] as const) : []);
  const resolved = await resolveChurchToolsAgendaSongs(db, scope.departmentId, scope.instanceUrl, templates.flatMap(({ sourceItems }) => sourceItems));
  let offset = 0;
  const rows = templates.map(({ sourceItems, eventDefaults, sourceAdminIds, sourceCalendarId, sourceStaffingSlots, unsupportedTime, unsupportedAdministrators, ...template }) => {
    const items = resolved.slice(offset, offset + sourceItems.length);
    offset += sourceItems.length;
    const localResponsibleContactIds = (sourceAdminIds ?? []).flatMap(id => {
      const contactId = mappedAdmins.get(id);
      return contactId ? [contactId] : [];
    });
    const defaults: ServiceEventTemplateDefaults = { ...eventDefaults,
      ...(localResponsibleContactIds.length ? { localResponsibleContactIds, delegateStaffing: true } : {}) };
    const omissions = new Set(template.omitted);
    if (defaults.title) omissions.delete("default_event_title");
    if (unsupportedTime) omissions.add("default_event_time_and_duration");
    else if (defaults.startTime) omissions.delete("default_event_time_and_duration");
    if (unsupportedAdministrators) omissions.add("default_event_administrators");
    else if (sourceAdminIds?.length === localResponsibleContactIds.length) omissions.delete("default_event_administrators");
    const sourceCalendarKey = sourceCalendarId && churchToolsTemplateCalendarKey(scope, sourceCalendarId);
    const selectedCalendar = sourceCalendarKey ? calendars.selected.get(sourceCalendarKey) : undefined;
    const calendarMapping = sourceCalendarKey ? { sourceCalendarKey, calendarId: selectedCalendar?.id ?? null,
      calendarName: selectedCalendar?.name ?? null, calendarScope: selectedCalendar?.scope ?? null } : undefined;
    if (selectedCalendar) omissions.delete("default_calendar");
    const resolvedStaffing = sourceStaffingSlots && resolveChurchToolsTemplateStaffingPositions(scope, sourceStaffingSlots, staffing.selected);
    if (resolvedStaffing?.unavailableTeams)
      omissions.add("unavailable_role_teams");
    if (resolvedStaffing && !resolvedStaffing.unavailableRoleNames) omissions.delete("unavailable_role_names");
    if (sourceItems.some(({ sourceSongId, sourceArrangementId }, index) =>
      (sourceSongId && !items[index].songId) || (sourceArrangementId && !items[index].arrangementId))) omissions.add("unlinked_songs_or_arrangements");
    const legacySourceHash = hash([template, sourceItems, items]);
    const hasDefaults = Object.keys(defaults).length > 0;
    const defaultsSourceHash = hasDefaults || sourceAdminIds ? hash([legacySourceHash, sourceAdminIds, defaults, unsupportedTime]) : legacySourceHash;
    const calendarSourceHash = sourceCalendarId ? hash([defaultsSourceHash, sourceCalendarId]) : defaultsSourceHash;
    // Receipts track source changes. The review revision separately binds local mapping choices.
    const sourceHash = sourceStaffingSlots ? hash([calendarSourceHash, sourceStaffingSlots]) : calendarSourceHash;
    const positions = resolvedStaffing?.positions ?? template.positions;
    // Map the original names simultaneously so swapped role names cannot cascade.
    const replacements = new Map(resolvedStaffing?.sourceRoles.map(role =>
      [nameKey(role.sourceName.normalize("NFC")), role.staffingRoleName ?? role.sourceName]));
    const mappedItems = scope.kind === "agenda" && replacements.size ? items.map(item => {
      if (!item.responsiblePositions?.length) return item;
      const mapped = (name: string) => replacements.get(nameKey(name.trim().normalize("NFC"))) ?? name;
      const names = [...new Set(item.responsiblePositions.map(mapped))];
      return { ...item, responsiblePositions: names, position: names.length === 1 ? names[0] : undefined,
        responsibilityText: item.responsibilityText?.replace(/\[([^\[\]]+)\]/g, (token, name: string) =>
          replacements.has(nameKey(name.trim().normalize("NFC"))) ? "[" + mapped(name) + "]" : token) };
    }) : items;
    const blocked = hasDefaults || selectedCalendar || positions.length ? template.blocked.filter(reason => reason !== "nothing_importable") : template.blocked;
    const prior = mapped.get(template.sourceId);
    const unchanged = prior && [sourceHash, calendarSourceHash, defaultsSourceHash, legacySourceHash].includes(prior.source_hash);
    const status = prior ? !prior.active ? "archived_local_copy" : unchanged ? "already_imported" : "source_changed"
      : blocked.length ? "unsupported"
      : localNames.has(nameKey(template.name)) || (names.get(nameKey(template.name)) ?? 0) > 1 ? "name_conflict" : "create";
    return { ...template, positions, items: mappedItems, omitted: [...omissions], blocked, eventDefaults: hasDefaults ? defaults : null,
      calendarMapping, staffingMappings: resolvedStaffing?.sourceRoles, sourceHash, status };
  });
  return { rows, calendarChoices: calendars.choices, staffingRoleChoices: staffing.choices, reviewHash: hash([scope, rows]) };
}

type Review = Awaited<ReturnType<typeof reviewChurchToolsServiceTemplates>>;
export function publicChurchToolsServiceTemplateReview(review: Review) {
  return { reviewHash: review.reviewHash, calendarChoices: review.calendarChoices, staffingRoleChoices: review.staffingRoleChoices, rows: review.rows.map(({ eventDefaults, sourceHash: _sourceHash, ...row }) => ({
    ...row,
    defaults: eventDefaults ? { title: eventDefaults.title, startTime: eventDefaults.startTime, endTime: eventDefaults.endTime,
      administratorCount: eventDefaults.localResponsibleContactIds?.length ?? 0 } : null,
  })) };
}

export async function applyChurchToolsServiceTemplates(db: Db, scope: Scope, review: Review, reviewHash: string, sourceIds: string[]) {
  const byId = new Map(review.rows.map((row) => [row.sourceId, row]));
  const selected = sourceIds.map((id) => byId.get(id));
  if (selected.some((row) => !row || (row.status !== "create" && row.status !== "already_imported"))) {
    throw new ServiceTemplateReviewError("A selected template changed or requires a separate review.");
  }
  const pending = selected.filter((row): row is Review["rows"][number] => row?.status === "create");
  if (!pending.length) return { created: 0, replayed: true };
  if (reviewHash !== review.reviewHash) throw new ServiceTemplateReviewError("Source templates or local copies changed. Open a fresh review.");
  for (const row of pending) {
    const templateId = randomUUID();
    await db.query(`INSERT INTO service_plan_templates(id,department_id,name,description,positions,items,event_defaults,calendar_id)
      VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8)`, [templateId, scope.departmentId, row.name, row.description,
      JSON.stringify(row.positions), JSON.stringify(row.items), row.eventDefaults ? JSON.stringify(row.eventDefaults) : null, row.calendarMapping?.calendarId ?? null]);
    const result = await db.query(`INSERT INTO churchtools_migration_service_templates(department_id,instance_url,kind,source_id,source_hash,template_id)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [scope.departmentId, scope.instanceUrl, scope.kind, row.sourceId, row.sourceHash, templateId]);
    if (!result.rowCount) throw new ServiceTemplateReviewError("A selected template already has a local copy.");
  }
  return { created: pending.length, replayed: false };
}
