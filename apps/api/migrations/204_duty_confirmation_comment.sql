ALTER TABLE service_staffing_roles
  ADD COLUMN IF NOT EXISTS allow_comment_on_confirmation BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE event_staffing_request_history
  ADD COLUMN confirmation_comment TEXT,
  ADD CONSTRAINT event_staffing_confirmation_comment_check CHECK (
    confirmation_comment IS NULL OR (status='accepted' AND origin='volunteer'
      AND btrim(confirmation_comment)=confirmation_comment AND char_length(confirmation_comment) BETWEEN 1 AND 500)
  );
