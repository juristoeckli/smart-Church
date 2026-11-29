ALTER TABLE event_staffing_request_history
  ADD COLUMN decline_reason TEXT,
  ADD CONSTRAINT event_staffing_request_history_decline_reason_check
    CHECK (decline_reason IS NULL OR
      (status='declined' AND origin='volunteer'
        AND btrim(decline_reason)=decline_reason AND char_length(decline_reason) BETWEEN 1 AND 500));
