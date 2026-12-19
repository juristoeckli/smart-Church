import assert from "node:assert/strict";
import {
  decryptMfaSecret, encryptMfaSecret, matchingTotpStep, mfaKeyAvailable,
  totpAtStep, validMfaRecoveryHashes, validMfaSecretCiphertext,
} from "../src/auth-mfa.ts";

// RFC 6238 Appendix B SHA-1 vectors, including the counter beyond 2038.
const seed = Buffer.from("12345678901234567890");
const base32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const vectors = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];
for (const [seconds, expected] of vectors) {
  const step = BigInt(Math.floor(seconds / 30));
  assert.equal(totpAtStep(seed, step, 8), expected);
  assert.equal(totpAtStep(seed, step), expected.slice(-6));
  assert.equal(matchingTotpStep(base32, expected.slice(-6), null, seconds * 1000), step);
  assert.equal(matchingTotpStep(base32, expected.slice(-6), step, seconds * 1000), null);
}

const now = 1234567890000;
const step = BigInt(Math.floor(now / 30000));
assert.equal(matchingTotpStep(base32, totpAtStep(seed, step - 1n), null, now), step - 1n);
assert.equal(matchingTotpStep(base32, totpAtStep(seed, step + 1n), step, now), step + 1n);
assert.equal(matchingTotpStep(base32, totpAtStep(seed, step + 2n), null, now), null);
assert.equal(matchingTotpStep(base32, 5924, null, now), null);
assert.equal(matchingTotpStep(base32, "005924", null, -1), null);

const account = "00000000-0000-4000-8000-000000000001";
const anotherAccount = "00000000-0000-4000-8000-000000000002";
const mfaKey = process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY;
const syncKey = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
try {
  process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY = "fixture-key-a";
  process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY = "fixture-sync-key";
  const encrypted = encryptMfaSecret(account, base32);
  assert.ok(validMfaSecretCiphertext(encrypted));
  assert.notEqual(encryptMfaSecret(account, base32), encrypted);
  assert.equal(decryptMfaSecret(account, encrypted), base32);
  assert.throws(() => decryptMfaSecret(anotherAccount, encrypted));

  const parts = encrypted.split(".");
  parts[3] = (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1);
  assert.throws(() => decryptMfaSecret(account, parts.join(".")));
  process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY = "fixture-key-b";
  assert.throws(() => decryptMfaSecret(account, encrypted));

  delete process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY;
  assert.ok(mfaKeyAvailable());
  const fallback = encryptMfaSecret(account, base32);
  assert.equal(decryptMfaSecret(account, fallback), base32);
  delete process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
  assert.equal(mfaKeyAvailable(), false);
  assert.throws(() => encryptMfaSecret(account, base32));
} finally {
  if (mfaKey === undefined) delete process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY;
  else process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY = mfaKey;
  if (syncKey === undefined) delete process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
  else process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY = syncKey;
}
assert.equal(validMfaRecoveryHashes(["a".repeat(64), "b".repeat(64)]), true);
assert.equal(validMfaRecoveryHashes(["a".repeat(64), "a".repeat(64)]), false);
assert.equal(validMfaRecoveryHashes(["not-a-hash"]), false);

console.log("MFA RFC 6238 vectors, accepted window, replay protection, encrypted seed binding, and recovery hash validation passed.");
