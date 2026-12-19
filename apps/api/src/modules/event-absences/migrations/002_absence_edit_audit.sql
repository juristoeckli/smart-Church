ALTER TABLE event_person_absence_audit DROP CONSTRAINT event_person_absence_audit_action_check;
ALTER TABLE event_person_absence_audit
  ADD CONSTRAINT event_person_absence_audit_action_check CHECK (action IN ('created','updated','cancelled'));
