CREATE TABLE service_staffing_role_watch_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL,
  user_id UUID NOT NULL,
  staffing_role_id UUID NOT NULL,
  event_id UUID NOT NULL,
  category_key TEXT NOT NULL CHECK (length(category_key) <= 80),
  mode TEXT NOT NULL CHECK (mode IN ('instant','digest')),
  due_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','claimed','sent','skipped','uncertain')),
  FOREIGN KEY (department_id,user_id,staffing_role_id)
    REFERENCES service_staffing_role_subscriptions(department_id,user_id,staffing_role_id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
);

CREATE INDEX service_staffing_role_watch_job_schedule_idx
  ON service_staffing_role_watch_jobs(state,due_at,department_id,user_id,staffing_role_id);
CREATE INDEX service_staffing_role_watch_job_subscription_idx
  ON service_staffing_role_watch_jobs(department_id,user_id,staffing_role_id);
CREATE INDEX service_staffing_role_watch_job_event_idx
  ON service_staffing_role_watch_jobs(department_id,event_id);
