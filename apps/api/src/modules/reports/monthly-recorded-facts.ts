import { recordedEventFactsCtes } from "./recorded-event-fact-values.js";

export const monthlyRecordedFactsSql = `
  ${recordedEventFactsCtes("AND event_date BETWEEN $2::date AND $3::date")}, builtin_month AS (
    SELECT date_trunc('month',event_date)::date AS month,id,label,unit,raw FROM builtin
  ), custom_month AS (
    SELECT date_trunc('month',event_date)::date AS month,id,label,kind,unit,archived_at,value FROM custom
  ), totals AS (
    SELECT month,id,label,'Recorded'::text AS source,NULL::text AS choice,unit,SUM(raw::numeric)::text AS total,
      count(*)::int AS samples
    FROM builtin_month GROUP BY month,id,label,unit
    UNION ALL
    SELECT month,id::text,label,CASE WHEN archived_at IS NULL THEN 'Custom' ELSE 'Archived custom' END,NULL,unit,
      SUM(value::numeric)::text,count(*)::int
    FROM custom_month WHERE kind='number' GROUP BY month,id,label,archived_at,unit
    UNION ALL
    SELECT month,id::text,label,CASE WHEN archived_at IS NULL THEN 'Custom' ELSE 'Archived custom' END,value,'',
      count(*)::text,count(*)::int
    FROM custom_month WHERE kind='select' GROUP BY month,id,label,archived_at,value
  )
  SELECT to_char(month,'YYYY-MM') AS month,label,source,choice,unit,total,samples
  FROM totals ORDER BY month,source,lower(label),id,unit,choice LIMIT 5001
`;
