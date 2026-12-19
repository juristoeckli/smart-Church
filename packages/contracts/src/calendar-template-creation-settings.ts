import { serviceRoleSlotLimit, type StaffingRoleSlotCount } from "./service-role-slot-counts.js";

export type CalendarTemplateCreationSettings = {
  signup?: { templateGroupId?: string; leadDays?: number; autoPublish?: boolean; deactivateAfterDays?: number } | null;
  event?: { templateId: string; roleSlotCounts?: StaffingRoleSlotCount[] } | null;
  resources?: Array<{ resourceId: string; quantity: number; leadInMinutes: number; cleanupMinutes: number }>;
};

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function objectWithKeys(value: unknown, allowed: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every(key => allowed.includes(key));
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && uuidPattern.test(value);
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseCalendarTemplateCreationSettings(value: unknown): CalendarTemplateCreationSettings | null {
  if (!objectWithKeys(value, ["signup", "event", "resources"])) return null;
  const result: CalendarTemplateCreationSettings = {};
  if (value.signup === null) result.signup = null;
  else if (value.signup !== undefined) {
    const signup = value.signup;
    if (!objectWithKeys(signup, ["templateGroupId", "leadDays", "autoPublish", "deactivateAfterDays"])) return null;
    const { templateGroupId, leadDays, autoPublish, deactivateAfterDays } = signup;
    if ((templateGroupId !== undefined && !uuid(templateGroupId))
      || (leadDays !== undefined && !integer(leadDays, 0, 365))
      || (autoPublish !== undefined && (typeof autoPublish !== "boolean" || (autoPublish && leadDays === undefined)))
      || (deactivateAfterDays !== undefined && (autoPublish !== true || !integer(deactivateAfterDays, 0, 365)))) return null;
    result.signup = {
      ...(templateGroupId !== undefined ? { templateGroupId: templateGroupId.toLowerCase() } : {}),
      ...(leadDays !== undefined ? { leadDays } : {}),
      ...(autoPublish !== undefined ? { autoPublish } : {}),
      ...(deactivateAfterDays !== undefined ? { deactivateAfterDays } : {}),
    };
  }
  if (value.event === null) result.event = null;
  else if (value.event !== undefined) {
    const event = value.event;
    if (!objectWithKeys(event, ["templateId", "roleSlotCounts"]) || !uuid(event.templateId)) return null;
    const roleSlotCounts: StaffingRoleSlotCount[] = [];
    const roles = new Set<string>();
    if (event.roleSlotCounts !== undefined) {
      if (!Array.isArray(event.roleSlotCounts) || event.roleSlotCounts.length > serviceRoleSlotLimit) return null;
      for (const role of event.roleSlotCounts) {
        if (!objectWithKeys(role, ["staffingRoleId", "count"]) || !uuid(role.staffingRoleId)
          || !integer(role.count, 0, serviceRoleSlotLimit)) return null;
        const staffingRoleId = role.staffingRoleId.toLowerCase();
        if (roles.has(staffingRoleId)) return null;
        roles.add(staffingRoleId);
        roleSlotCounts.push({ staffingRoleId, count: role.count });
      }
    }
    result.event = { templateId: event.templateId.toLowerCase(), ...(roleSlotCounts.length ? { roleSlotCounts } : {}) };
  }
  if (value.resources !== undefined) {
    if (!Array.isArray(value.resources) || value.resources.length > 20) return null;
    const seen = new Set<string>();
    result.resources = [];
    for (const resource of value.resources) {
      if (!objectWithKeys(resource, ["resourceId", "quantity", "leadInMinutes", "cleanupMinutes"])) return null;
      const { resourceId, quantity, leadInMinutes, cleanupMinutes } = resource;
      if (!uuid(resourceId) || !integer(quantity, 1, 10000)
        || !integer(leadInMinutes, 0, 10080) || !integer(cleanupMinutes, 0, 10080)) return null;
      const id = resourceId.toLowerCase();
      if (seen.has(id)) return null;
      seen.add(id);
      result.resources.push({ resourceId: id, quantity, leadInMinutes, cleanupMinutes });
    }
  }
  return result;
}
