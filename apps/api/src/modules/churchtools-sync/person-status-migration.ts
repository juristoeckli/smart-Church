type StatusTarget = "member" | "visitor" | "skip";
export type PersonStatusMapping = {
  sourceId: string;
  name: string;
  isMember: boolean;
  target: StatusTarget;
};
type Definition = PersonStatusMapping & { count: number };
type Row = Record<string, unknown>;
const maxStatuses = 500;
export const personStatusMappingsSchema = {
  type: "array", maxItems: maxStatuses, items: {
    type: "object", additionalProperties: false, required: ["sourceId", "name", "isMember", "target"],
    properties: {
      sourceId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
      name: { type: "string", minLength: 1, maxLength: 50 },
      isMember: { type: "boolean" },
      target: { type: "string", enum: ["member","visitor","skip"] },
    },
  },
};

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function eligible(profile: Row, id: string) {
  return positiveId(profile.id) && String(profile.id) === id && positiveId(profile.statusId)
    && profile.isArchived === false && profile.isDead === false;
}

// Only the reviewed encrypted row can supply a new contact's status. Missing
// classification or a vanished preview link must never turn into a new member.
export function reviewedNewStatus(record: Row) {
  const profile = record.sourceProfile;
  const target = record.personStatusTarget;
  if (record.action !== "create" || !record.personInstanceUrl || !profile || typeof profile !== "object"
    || !eligible(profile as Row, String(record.sourceId))) return null;
  return target === "member" || target === "visitor" ? target : null;
}

export function preparePersonStatuses(masterdata: { data?: { statuses?: unknown } } | null, choices: PersonStatusMapping[] = []) {
  const statuses = masterdata?.data?.statuses;
  if (!Array.isArray(statuses) || !statuses.length || statuses.length > maxStatuses)
    throw new Error("ChurchTools status definitions are unavailable. Check permissions or preview without status mapping.");
  const byId = new Map<string, Definition>();
  for (const status of statuses) {
    const name = typeof status?.name === "string" ? status.name.trim() : "";
    if (!positiveId(status?.id) || !name || name.length > 50 || /[\p{Cc}\p{Cf}]/u.test(name)
      || typeof status.isMember !== "boolean" || byId.has(String(status.id))) {
      throw new Error("ChurchTools returned an invalid or duplicate person status. Check the source definitions.");
    }
    const sourceId = String(status.id);
    byId.set(sourceId, { sourceId, name, isMember: status.isMember, count: 0, target: status.isMember ? "member" : "visitor" });
  }
  const applied = new Set<string>();
  for (const choice of choices) {
    const row = byId.get(choice.sourceId);
    if (!row || applied.has(choice.sourceId) || row.name !== choice.name || row.isMember !== choice.isMember
      || !["member","visitor","skip"].includes(choice.target)) {
      throw new Error("Status definitions changed or are duplicated. Reset the choices and preview again.");
    }
    row.target = choice.target;
    applied.add(row.sourceId);
  }
  const summary = { definitions: [...byId.values()], unmapped: 0 };
  return {
    summary,
    classify(profile: Row, id: string) {
      const row = eligible(profile, id) ? byId.get(String(profile.statusId)) : undefined;
      if (!row) {
        summary.unmapped++;
        return { personStatusTarget: "skip" as const };
      }
      row.count++;
      return { personStatusName: row.name, personStatusTarget: row.target };
    },
  };
}
