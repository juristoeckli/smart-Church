import { eventCommunityCalendarLinksSql } from "./event-community-calendars.js";

export const recordedEventFactsSchemaAvailableSql = `
  to_regclass('public.service_event_fact_definitions') IS NOT NULL
    AND (SELECT count(*)=2 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='service_events' AND column_name=ANY(ARRAY['recorded_facts','cancelled_at']))`;

const localRecordedFacts = "department_id=$1 AND cancelled_at IS NULL AND recorded_facts IS NOT NULL";
const integerValue = "^(0|[1-9][0-9]{0,8})$";
const decimalValue = "^(0|[1-9][0-9]{0,8})([.][0-9]{1,3})?$";
const signedDecimalValue = "^-?(0|[1-9][0-9]{0,8})([.][0-9]{1,3})?$";
const currencyCode = "^[A-Z]{3}$";

export function recordedEventFactsCtes(scope = "") {
  return `
    WITH event_facts AS (
      SELECT id,event_date,title,kind,start_time,recorded_facts AS facts
      FROM service_events WHERE ${localRecordedFacts} ${scope}
    ), builtin AS (
      SELECT f.id AS event_id,f.event_date,fact.id,label,unit,raw
      FROM event_facts f CROSS JOIN LATERAL (VALUES
        ('visitors','Visitors','',f.facts->>'visitors'),
        ('firstTimeVisitors','First-time visitors','',f.facts->>'firstTimeVisitors'),
        ('collection','Collection',f.facts->'collection'->>'currency',f.facts->'collection'->>'amount')
      ) fact(id,label,unit,raw)
      WHERE CASE WHEN fact.id='collection' THEN unit ~ '${currencyCode}' AND raw ~ '${decimalValue}'
        ELSE raw ~ '${integerValue}' END
    ), custom AS (
      SELECT f.id AS event_id,f.event_date,d.id,d.label,d.kind,d.unit,d.archived_at,data.value
      FROM event_facts f CROSS JOIN LATERAL jsonb_each(
        CASE WHEN jsonb_typeof(f.facts->'custom')='object' THEN f.facts->'custom' ELSE '{}'::jsonb END
      ) entry(key,raw)
      JOIN service_event_fact_definitions d ON d.department_id=$1 AND d.id::text=entry.key
      CROSS JOIN LATERAL (SELECT entry.raw #>> '{}' AS value) data
      WHERE jsonb_typeof(entry.raw)='string'
        AND CASE WHEN d.kind='number' THEN data.value ~ '${signedDecimalValue}'
          WHEN d.kind='select' THEN char_length(data.value) BETWEEN 1 AND 80 AND btrim(data.value)<>''
          ELSE false END
    )`;
}

export function designerRecordedEventFactsSql(maxRows: number, appointments = false, generations = false) {
  return `${recordedEventFactsCtes()}, facts AS (
    SELECT event_id,CASE WHEN id='collection' THEN 'collection_'||unit ELSE id END AS key,to_jsonb(raw::numeric) AS value FROM builtin
    UNION ALL
    SELECT event_id,'fact_'||replace(id::text,'-',''),CASE WHEN kind='number' THEN to_jsonb(value::numeric) ELSE to_jsonb(value) END FROM custom
  ), data AS (
    SELECT event_id,jsonb_object_agg(key,value) AS values FROM facts GROUP BY event_id
  ), relevant_events AS (
    SELECT event.id AS event_id,event.event_date,event.title,event.kind,event.start_time,data.values
    FROM event_facts event JOIN data ON data.event_id=event.id
    ORDER BY event.event_date DESC,event.start_time DESC,event.id LIMIT ${maxRows}
  ), calendar_links AS (${eventCommunityCalendarLinksSql(appointments, generations)}), calendar_names AS (
    SELECT event_id,array_agg(DISTINCT calendar_name ORDER BY calendar_name) AS names
    FROM calendar_links GROUP BY event_id
  )
  SELECT event.event_date::text AS "eventDate",event.title,event.kind,event.values AS "factValues",
    location.name AS campus, COALESCE(array_to_string(calendar_names.names,' · '),'No community calendar') AS calendar,
    COALESCE(calendar_names.names,'{}') AS "calendarNames"
  FROM relevant_events event
  JOIN departments location ON location.id=$1
  LEFT JOIN calendar_names ON calendar_names.event_id=event.event_id
  ORDER BY event.event_date DESC,event.start_time DESC,event.event_id`;
}

export const designerRecordedEventFactFieldsSql = `
  WITH currencies AS (
    SELECT event.recorded_facts->'collection'->>'currency' AS currency
    FROM service_events event WHERE ${localRecordedFacts} AND event.recorded_facts->'collection'->>'amount' ~ '${decimalValue}'
    UNION
    SELECT substring(selection.value #>> '{}' FROM 12)
    FROM saved_designer_reports design
    CROSS JOIN LATERAL (VALUES ('$.columns[*]'::jsonpath), ('$.filters[*].field'), ('$.sortBy'),
      ('$.groupBy[*]'), ('$.pivotBy[*]'), ('$.aggregate.field')) field(path)
    CROSS JOIN LATERAL jsonb_path_query(design.definition,field.path) selection(value)
    WHERE design.department_id=$1 AND design.definition->>'dataset'='eventFacts'
      AND (design.owner_user_id=$2 OR design.share_scope='department')
      AND selection.value #>> '{}' ~ '^collection_[A-Z]{3}$'
  ), fields AS (
    SELECT 'collection_'||currency AS key,'Collection ('||currency||')' AS label,'number' AS type,true AS fractional,0 AS sort
    FROM currencies WHERE currency ~ '${currencyCode}'
    UNION ALL
    SELECT 'fact_'||replace(id::text,'-',''),label||COALESCE(' ('||unit||')','')||
      CASE WHEN archived_at IS NULL THEN '' ELSE ' (archived)' END,
      CASE WHEN kind='number' THEN 'number' ELSE 'text' END,kind='number',CASE WHEN archived_at IS NULL THEN 1 ELSE 2 END
    FROM service_event_fact_definitions WHERE department_id=$1
  )
  SELECT key,label,type,fractional FROM fields ORDER BY sort,lower(label),key
`;
