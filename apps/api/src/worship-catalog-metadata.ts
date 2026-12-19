export const worshipCcliPattern = "^[1-9][0-9]{0,11}$";
export const worshipMeterPattern = "^(?:[1-9]|[1-5][0-9]|6[0-4])/(?:1|2|4|8|16|32|64)$";
export const worshipLabelsSchema = { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 60 } } as const;
export const worshipTempoSchema = { anyOf: [{ type: "integer", minimum: 1, maximum: 400 }, { type: "null" }] } as const;
// Validate this value without allowing Ajv to coerce false or a blank string into zero.
export const worshipDurationSchema = { description: "Whole seconds from 0 to 86400, or null." } as const;
export const worshipMeterSchema = { anyOf: [{ type: "string", pattern: worshipMeterPattern }, { type: "null" }] } as const;
export const worshipCcliSchema = { anyOf: [{ type: "string", pattern: worshipCcliPattern }, { type: "null" }] } as const;

const controls = /[\u0000-\u001f\u007f-\u009f]/;
const ccliNumberPattern = new RegExp(worshipCcliPattern);
const meterPattern = new RegExp(worshipMeterPattern);

export function normalizedWorshipLabels(labels: unknown): string[] | null {
  if (!Array.isArray(labels) || labels.length > 20) return null;
  const unique = new Map<string, string>();
  for (const raw of labels) {
    if (typeof raw !== "string" || controls.test(raw) || raw.includes(",")) return null;
    const label = raw.normalize("NFC").trim();
    if (!label || label.length > 60) return null;
    const key = label.toLowerCase();
    if (!unique.has(key)) unique.set(key, label);
  }
  return [...unique.values()];
}

export function validWorshipArrangementSource(source: unknown): source is string {
  return typeof source === "string" && source.length <= 160 && !controls.test(source);
}

export function validWorshipSongMetadata(row: Record<string, unknown>) {
  return (row.ccli_number === null || typeof row.ccli_number === "string" && ccliNumberPattern.test(row.ccli_number))
    && [row.categories, row.tags].every(labels => {
      const normalized = normalizedWorshipLabels(labels);
      return normalized !== null && JSON.stringify(normalized) === JSON.stringify(labels);
    });
}

export function validWorshipArrangementDuration(value: unknown) {
  return value === null || (typeof value === "number" && Number.isInteger(value)
    && value >= 0 && value <= 86_400);
}

export function validWorshipArrangementMetadata(row: Record<string, unknown>) {
  return (row.bpm === null || typeof row.bpm === "number" && Number.isInteger(row.bpm) && row.bpm >= 1 && row.bpm <= 400)
    && (row.time_signature === null || typeof row.time_signature === "string" && meterPattern.test(row.time_signature))
    && validWorshipArrangementSource(row.source) && row.source === row.source.trim();
}
