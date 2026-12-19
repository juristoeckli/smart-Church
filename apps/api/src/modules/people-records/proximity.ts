import type { Pool, PoolClient } from "pg";

export type Proximity = { nearContactId?: string; nearPostalCode?: string; radiusKm?: number };
export const proximityProperties = {
  nearContactId: { type: "string", format: "uuid" },
  nearPostalCode: { type: "string", minLength: 1, maxLength: 24 },
  radiusKm: { type: "number", minimum: 0.1, maximum: 20000 },
};
export const savedProximity = `criteria->>'nearContactId' AS "nearContactId",
  criteria->>'nearPostalCode' AS "nearPostalCode",criteria->'radiusKm' AS "radiusKm"`;

export async function resolveProximity(db: Pool | PoolClient, department: string, input: Proximity) {
  const { nearContactId, radiusKm } = input;
  const nearPostalCode = input.nearPostalCode?.trim();
  if (nearContactId === undefined && nearPostalCode === undefined && radiusKm === undefined) return { criteria: {}, values: [null,null,null] };
  if (radiusKm === undefined || Boolean(nearContactId) === Boolean(nearPostalCode) || nearPostalCode === "")
    throw new Error("Choose one nearby person or postal code and a radius.");
  // Average unit vectors so a postal area spanning the date line stays near it.
  const result = await db.query<{ latitude: number; longitude: number }>(`
    WITH points AS (
      SELECT radians(map_latitude) lat, radians(map_longitude) lon FROM contacts
      WHERE department_id=$1 AND archived_at IS NULL AND map_latitude IS NOT NULL
        AND (id=$2::uuid OR upper(postal_address->>'postalCode')=upper($3::text))
    ), center AS (
      SELECT avg(cos(lat)*cos(lon)) x, avg(cos(lat)*sin(lon)) y, avg(sin(lat)) z FROM points
    )
    SELECT atan2(z,sqrt(x*x+y*y)) AS latitude, atan2(y,x) AS longitude
    FROM center WHERE x*x+y*y+z*z > 1e-20`, [department,nearContactId ?? null,nearPostalCode ?? null]);
  if (!result.rowCount) throw new Error("No active map center found at this location for that person or postal code.");
  return { criteria: { nearContactId, nearPostalCode, radiusKm }, values: [result.rows[0].latitude,result.rows[0].longitude,radiusKm] };
}

// Compare haversines directly; the allowed radius never reaches half the circumference.
export function withinRadius(lat: string, lon: string, km: string) {
  return `(${km}::float8 IS NULL OR (c.map_latitude IS NOT NULL AND
    power(sin((radians(c.map_latitude)-${lat}::float8)/2),2)
      + cos(radians(c.map_latitude))*cos(${lat}::float8)*power(sin((radians(c.map_longitude)-${lon}::float8)/2),2)
    <= power(sin(${km}::float8/(2*6371.0088)),2)))`;
}
