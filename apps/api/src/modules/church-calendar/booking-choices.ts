import type { Pool } from "pg";

export async function calendarBookingChoices(pool: Pick<Pool, "query">, departmentId: string, viewer: string | null,
  manager: boolean, query = "", offset = 0) {
  const { rows } = await pool.query(
    `SELECT b.id,b.purpose,r.name,to_char(b.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at
       FROM resource_bookings b JOIN bookable_resources r ON r.id=b.resource_id AND r.department_id=b.department_id
      WHERE b.department_id=$1 AND b.status='approved' AND ($2 OR b.requested_by=$3)
        AND (($4='' AND b.starts_at>=now()-interval '90 days') OR
             ($4<>'' AND strpos(lower(r.name || ' ' || b.purpose || ' ' || to_char(b.starts_at,'YYYY-MM-DD HH24:MI')),lower($4))>0))
      ORDER BY b.starts_at,r.name,b.id LIMIT 51 OFFSET $5`,
    [departmentId,manager,viewer,query.trim(),offset]);
  return { items: rows.slice(0,50), more: rows.length>50 };
}
