CREATE TABLE event_staffing_request_history (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL,
  event_id UUID NOT NULL,
  contact_id UUID,
  contact_name TEXT NOT NULL CHECK (char_length(trim(contact_name)) BETWEEN 1 AND 240),
  position_index INTEGER NOT NULL CHECK (position_index >= 0),
  position_name TEXT NOT NULL CHECK (char_length(trim(position_name)) BETWEEN 1 AND 2000),
  status TEXT NOT NULL CHECK (status IN ('pending','accepted','declined','cleared','reassigned')),
  origin TEXT NOT NULL CHECK (origin IN ('existing','roster','volunteer','swap','import')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE SET NULL (contact_id)
);

CREATE INDEX event_staffing_request_history_event_idx
  ON event_staffing_request_history(department_id,event_id,recorded_at DESC,id DESC);
CREATE INDEX event_staffing_request_history_contact_idx
  ON event_staffing_request_history(department_id,contact_id,recorded_at DESC,id DESC) WHERE contact_id IS NOT NULL;
CREATE INDEX event_staffing_request_history_contact_fk_idx ON event_staffing_request_history(contact_id) WHERE contact_id IS NOT NULL;

INSERT INTO event_staffing_request_history
  (id,department_id,event_id,contact_id,contact_name,position_index,position_name,status,origin,recorded_at)
SELECT gen_random_uuid(),event.department_id,event.id,person.id,
  left(COALESCE(NULLIF(trim(concat_ws(' ',person.first_name,person.last_name)),''),'Volunteer'),240),
  response.position_index,left(trim(event.positions->response.position_index->>'name'),2000),
  response.status,'existing',COALESCE(response.responded_at,response.updated_at)
FROM event_position_responses response
JOIN service_events event ON event.id=response.event_id
JOIN contacts person ON person.id=response.contact_id AND person.department_id=event.department_id
WHERE event.source_system IS NULL
  AND lower(event.positions->response.position_index->>'contactId')=response.contact_id::text
  AND NULLIF(trim(event.positions->response.position_index->>'name'),'') IS NOT NULL;
