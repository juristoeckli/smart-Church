ALTER TABLE service_staffing_roles
  ADD COLUMN IF NOT EXISTS send_service_request_emails boolean NOT NULL DEFAULT true;
