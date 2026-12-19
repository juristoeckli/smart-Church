import type { PoolClient } from "pg";
import { postalAddressLimits, type PostalAddress } from "../../contact-address.js";

const addressFields = {
  street: "street", addressAddition: "additionalLine", zip: "postalCode", city: "city", country: "country",
} as const;

export function readPersonLocation(value: unknown, sourceId: string) {
  const profile = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const address: PostalAddress = {};
  const fields: string[] = [];
  let invalidAddress = false;
  for (const [field, key] of Object.entries(addressFields)) {
    const part = profile[field];
    if (part == null || (typeof part === "string" && !part.trim())) continue;
    if (typeof part !== "string" || part.trim().length > postalAddressLimits[key] || /[\x00-\x1f\x7f]/.test(part)) {
      invalidAddress = true;
      break;
    }
    address[key] = part.trim();
    fields.push(field);
  }
  const {latitude, longitude} = profile;
  // Loose coordinates describe a different precision. Never combine or substitute them.
  const pin = typeof latitude === "number" && Math.abs(latitude) <= 90
    && typeof longitude === "number" && Math.abs(longitude) <= 180 ? {latitude,longitude} : null;
  const mismatch = profile.id != null && String(profile.id) !== sourceId;
  const invalid = mismatch || invalidAddress || (!pin && (latitude != null || longitude != null));
  const usable = !mismatch && !invalidAddress;
  return {
    address: usable && fields.length ? address : null,
    pin: usable ? pin : null,
    invalid,
    mapped: usable ? [...fields, ...(pin ? ["latitude","longitude"] : [])] : [],
  };
}

export async function fillPersonLocation(db: PoolClient, departmentId: string, contactId: string, sourceId: string, profile: unknown) {
  const {address,pin} = readPersonLocation(profile, sourceId);
  if (!address && !pin) return;
  await db.query(`UPDATE contacts SET postal_address=$3::jsonb,map_latitude=$4,map_longitude=$5,updated_at=now()
    WHERE department_id=$1 AND id=$2 AND postal_address='{}'::jsonb
      AND map_latitude IS NULL AND map_longitude IS NULL`,
    [departmentId, contactId, JSON.stringify(address ?? {}), pin?.latitude ?? null, pin?.longitude ?? null]);
}
