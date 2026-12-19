import { normalizePrivacyConsentEvidence, type PrivacyConsentEvidence } from "./privacy-consent.js";

/** Older signup payloads predate consent. A current payload must explicitly
 * carry captured self-consent or null for a form submitted with it disabled. */
export function pendingSignupConsent(row: Record<string, unknown>, includesEvidence: boolean, includesMethod=true): PrivacyConsentEvidence | null {
  if (!row || typeof row !== "object" || Array.isArray(row) || Object.hasOwn(row,"consent_evidence") !== includesEvidence) {
    throw new Error("The signup snapshot contains invalid or missing consent evidence.");
  }
  if (!includesEvidence || row.consent_evidence===null) return null;
  const evidence = normalizePrivacyConsentEvidence(row.consent_evidence);
  if (!includesMethod && evidence.methodCode!==undefined) throw new Error("The older signup snapshot contains consent method metadata.");
  if (evidence.kind!=="self") throw new Error("A public signup must contain its applicant's own consent evidence.");
  return evidence;
}
