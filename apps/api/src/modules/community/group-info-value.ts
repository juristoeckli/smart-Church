import { randomUUID } from "node:crypto";

export const groupInfoKinds = ["text", "multiline", "number", "boolean", "date", "datetime", "select", "multiselect", "either_or"] as const;
export const groupInfoAudiences = ["location", "members", "leaders", "managers"] as const;
export const groupInfoFieldLimit = 100;
export const groupInfoPositionLimit = 10_000;
export type GroupInfoKind = typeof groupInfoKinds[number];
export type GroupInfoAudience = typeof groupInfoAudiences[number];
export type GroupInfoValue = string | number | boolean | string[];
export type GroupInfoOption = { id: string; label: string };
export type GroupInfoOptionDraft = { id?: string; label: string };
export type GroupInfoDefinition = {
  id: string;
  label: string;
  kind: GroupInfoKind;
  audience: GroupInfoAudience;
  active: boolean;
  position: number;
  revision: number;
  options: GroupInfoOption[];
};

const datePattern = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const datetimePattern = /^((?!0000)\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const invalidText = /\p{Cc}/u;

export function normalizeGroupInfoLabel(input: string) {
  const value = input.trim();
  return value && !invalidText.test(value) ? value : null;
}

export function groupInfoHasOptions(kind: GroupInfoKind) {
  return kind === "select" || kind === "multiselect" || kind === "either_or";
}

export function normalizeGroupInfoOptions(kind: GroupInfoKind, input: GroupInfoOptionDraft[], previous: GroupInfoOption[] = []) {
  if (!groupInfoHasOptions(kind)) return input.length ? null : [];
  if (!input.length) return null;
  const knownIds = new Set(previous.map(option => option.id));
  const labels = new Set<string>();
  const ids = new Set<string>();
  const result: GroupInfoOption[] = [];
  for (const draft of input) {
    const label = normalizeGroupInfoLabel(draft.label);
    const id = draft.id?.toLowerCase() ?? randomUUID();
    if (!label || labels.has(label.toLowerCase()) || ids.has(id) || (draft.id && !knownIds.has(id))) return null;
    labels.add(label.toLowerCase());
    ids.add(id);
    result.push({ id, label });
  }
  return result;
}

function validDate(value: string) {
  if (!datePattern.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// undefined denotes invalid, while null removes the answer.
export function normalizeGroupInfoValue(field: GroupInfoDefinition, value: unknown): GroupInfoValue | null | undefined {
  if (value === null) return null;
  switch (field.kind) {
    case "text": {
      if (typeof value !== "string" || [...value].length > 500 || invalidText.test(value)) return undefined;
      return value.trim() || null;
    }
    case "multiline": {
      if (typeof value !== "string" || [...value].length > 4000) return undefined;
      const text = value.replace(/\r\n?/g, "\n");
      if (invalidText.test(text.replace(/[\n\t]/g, ""))) return undefined;
      return text.trim() || null;
    }
    case "number":
      return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "date":
      return typeof value === "string" && validDate(value) ? value : undefined;
    case "datetime": {
      const match = typeof value === "string" ? datetimePattern.exec(value) : null;
      if (!match || !validDate(match[1])) return undefined;
      const [, date, hours, minutes, seconds = "00"] = match;
      return `${date}T${hours}:${minutes}:${seconds}`;
    }
    case "either_or":
    case "select": {
      const id = typeof value === "string" ? value.toLowerCase() : null;
      return id && field.options.some(option => option.id === id) ? id : undefined;
    }
    case "multiselect": {
      if (!Array.isArray(value) || value.some(choice => typeof choice !== "string")) return undefined;
      const ids = new Set<string>(value.map(choice => choice.toLowerCase()));
      if (ids.size !== value.length) return undefined;
      const ordered = field.options.filter(option => ids.has(option.id)).map(option => option.id);
      if (ordered.length !== ids.size) return undefined;
      return ordered.length ? ordered : null;
    }
  }
}
