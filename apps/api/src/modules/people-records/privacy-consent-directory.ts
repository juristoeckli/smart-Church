export const consentDirectoryStatuses = ["granted", "missing", "withdrawn"] as const;
export const consentDirectoryGrantors = ["self", "guardian", "unspecified"] as const;
export type ConsentDirectoryStatus = typeof consentDirectoryStatuses[number];
export type ConsentDirectoryGrantor = typeof consentDirectoryGrantors[number];

export type ConsentDirectoryCriteria = {
  consentStatus?: ConsentDirectoryStatus | "" | null;
  consentAcceptedFrom?: string | null;
  consentAcceptedThrough?: string | null;
  consentMethodCode?: string | null;
  consentGrantor?: ConsentDirectoryGrantor | "" | null;
};

const statusSchema = { type: "string", enum: consentDirectoryStatuses } as const;
const dateSchema = { type: "string", format: "date" } as const;
const methodSchema = { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" } as const;
const grantorSchema = { type: "string", enum: consentDirectoryGrantors } as const;

export const consentDirectoryQueryProperties = {
  consentStatus: statusSchema,
  consentAcceptedFrom: dateSchema,
  consentAcceptedThrough: dateSchema,
  consentMethodCode: methodSchema,
  consentGrantor: grantorSchema,
};
export const consentDirectorySavedProperties = {
  consentStatus: { anyOf: [statusSchema, { enum: ["", null] }] },
  consentAcceptedFrom: { anyOf: [dateSchema, { type: "null" }] },
  consentAcceptedThrough: { anyOf: [dateSchema, { type: "null" }] },
  consentMethodCode: { anyOf: [methodSchema, { type: "null" }] },
  consentGrantor: { anyOf: [grantorSchema, { enum: ["", null] }] },
};

function validDate(value: string) {
  if (!/^(?!0000-)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeConsentDirectoryCriteria(input: ConsentDirectoryCriteria) {
  const consentStatus = input.consentStatus || null;
  const consentAcceptedFrom = input.consentAcceptedFrom || null;
  const consentAcceptedThrough = input.consentAcceptedThrough || null;
  const consentMethodCode = input.consentMethodCode || null;
  const consentGrantor = input.consentGrantor || null;
  if ((consentStatus && !consentDirectoryStatuses.includes(consentStatus))
    || (consentGrantor && !consentDirectoryGrantors.includes(consentGrantor))
    || (consentMethodCode && !/^[a-z][a-z0-9-]{0,63}$/.test(consentMethodCode))) {
    throw new Error("Choose valid privacy consent filters.");
  }
  if ((consentAcceptedFrom && !validDate(consentAcceptedFrom)) || (consentAcceptedThrough && !validDate(consentAcceptedThrough))
    || (consentAcceptedFrom && consentAcceptedThrough && consentAcceptedFrom > consentAcceptedThrough)) {
    throw new Error("Choose a valid privacy consent date range.");
  }
  return { consentStatus, consentAcceptedFrom, consentAcceptedThrough, consentMethodCode, consentGrantor };
}

export const consentDirectoryColumns = ["consentStatus", "consentAcceptedOn", "consentMethodLabel", "consentGrantor"] as const;

// Select the latest declaration from the contact and the currently linked
// account at this same location. Each branch can use its individual index.
export const privacyConsentDirectoryJoin = `
  LEFT JOIN LATERAL (
    SELECT latest.status,
      CASE WHEN latest.status='granted' THEN latest.evidence->>'acceptedOn' END AS accepted_on,
      COALESCE(NULLIF(latest.evidence->>'methodCode',''), CASE latest.source
        WHEN 'group-signup' THEN 'group-form'
        WHEN 'self-signup' THEN 'direct-online'
        WHEN 'self' THEN 'direct-online'
        WHEN 'guardian' THEN 'direct-online' END) AS method_code,
      CASE WHEN NULLIF(latest.evidence->>'methodCode','') IS NOT NULL
        THEN COALESCE(NULLIF(latest.evidence->>'methodLabel',''),latest.evidence->>'methodCode')
        WHEN latest.source='group-signup' THEN 'Group registration form'
        WHEN latest.source IN ('self-signup','self','guardian') THEN 'Direct online consent'
      END AS method_label,
      CASE WHEN latest.evidence->>'grantor' IN ('self','guardian','unspecified') THEN latest.evidence->>'grantor'
        WHEN latest.evidence->>'kind' IN ('self','guardian') THEN latest.evidence->>'kind'
        ELSE 'unspecified' END AS grantor
    FROM (
      (SELECT consent.id,consent.status,consent.source,consent.evidence,consent.recorded_at
         FROM privacy_consent_records consent
         WHERE consent.department_id=c.department_id AND consent.contact_id=c.id
         ORDER BY consent.recorded_at DESC,consent.id DESC LIMIT 1)
      UNION ALL
      (SELECT consent.id,consent.status,consent.source,consent.evidence,consent.recorded_at
         FROM privacy_consent_records consent
         WHERE consent.department_id=c.department_id AND consent.user_id=(
           SELECT member.user_id FROM department_memberships member WHERE member.department_id=c.department_id AND member.contact_id=c.id
         )
         ORDER BY consent.recorded_at DESC,consent.id DESC LIMIT 1)
      ORDER BY recorded_at DESC,id DESC LIMIT 1
    ) latest
  ) consent_directory ON true`;

export const privacyConsentDirectoryColumns = `
  COALESCE(consent_directory.status,'missing') AS "consentStatus",
  consent_directory.accepted_on AS "consentAcceptedOn",
  consent_directory.method_code AS "consentMethodCode",
  consent_directory.method_label AS "consentMethodLabel",
  consent_directory.grantor AS "consentGrantor"`;

export function privacyConsentDirectoryFilter(parameter: "$19" | "$17") {
  const criterion = (key: keyof ConsentDirectoryCriteria) => `(${parameter}::jsonb->>'${key}')`;
  const status = criterion("consentStatus");
  const from = criterion("consentAcceptedFrom");
  const through = criterion("consentAcceptedThrough");
  const method = criterion("consentMethodCode");
  const grantor = criterion("consentGrantor");
  return `(${status} IS NULL OR COALESCE(consent_directory.status,'missing')=${status})
    AND (${from} IS NULL OR consent_directory.accepted_on>=${from})
    AND (${through} IS NULL OR consent_directory.accepted_on<=${through})
    AND (${method} IS NULL OR consent_directory.method_code=${method}
      OR (${method}='unspecified' AND consent_directory.status IS NOT NULL AND consent_directory.method_code IS NULL))
    AND (${grantor} IS NULL OR consent_directory.grantor=${grantor})`;
}

export const privacyConsentSavedSelection = `criteria->>'consentStatus' AS "consentStatus",
  criteria->>'consentAcceptedFrom' AS "consentAcceptedFrom",
  criteria->>'consentAcceptedThrough' AS "consentAcceptedThrough",
  criteria->>'consentMethodCode' AS "consentMethodCode",
  criteria->>'consentGrantor' AS "consentGrantor"`;
