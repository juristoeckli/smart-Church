CREATE TABLE service_duty_preferences (
  department_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  staffing_role_id UUID NOT NULL,
  maximum_per_month SMALLINT CHECK (maximum_per_month BETWEEN 0 AND 100),
  time_preference TEXT NOT NULL DEFAULT 'any'
    CHECK (time_preference IN ('any','prefer_mornings','prefer_evenings','mornings_only','evenings_only')),
  spouse_preference TEXT NOT NULL DEFAULT 'either' CHECK (spouse_preference IN ('either','together','apart')),
  PRIMARY KEY (department_id,contact_id,staffing_role_id),
  FOREIGN KEY (contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,staffing_role_id) REFERENCES service_staffing_roles(department_id,id) ON DELETE CASCADE
);

CREATE INDEX service_duty_preferences_role_idx ON service_duty_preferences(department_id,staffing_role_id,contact_id);
