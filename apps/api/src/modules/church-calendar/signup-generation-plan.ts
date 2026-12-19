import { cleanLocalDateTime } from "../../calendar-occurrences.js";

type SignupException = { cancelled: boolean; overrides?: Record<string, unknown> };
type SignupBase = { signupGroupId?: string | null; internalOnly: boolean };

const groupId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function validGroupLink(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && groupId.test(value);
}

export function planCalendarSignupOccurrences(
  starts: string[], base: SignupBase, exceptions: ReadonlyMap<string, SignupException>,
) {
  const eligible: Array<{ original: string; startsAt: string }> = [];
  let alreadyLinked = 0;
  let skippedCancelled = 0;
  let skippedInternal = 0;

  for (const original of new Set(starts)) {
    const exception = exceptions.get(original);
    if (exception?.cancelled) {
      skippedCancelled += 1;
      continue;
    }
    const overrides = exception?.overrides ?? {};
    if (base.internalOnly || (overrides.internalOnly != null && overrides.internalOnly !== false)) {
      skippedInternal += 1;
      continue;
    }
    const signupOverride = Object.hasOwn(overrides, "signupGroupId") ? overrides.signupGroupId : undefined;
    const effectiveLink = signupOverride === null || validGroupLink(signupOverride) ? signupOverride : base.signupGroupId;
    if (validGroupLink(effectiveLink)) {
      alreadyLinked += 1;
      continue;
    }
    eligible.push({ original, startsAt: cleanLocalDateTime(overrides.startsAt) ?? original });
  }

  return { eligible, alreadyLinked, skippedCancelled, skippedInternal };
}
