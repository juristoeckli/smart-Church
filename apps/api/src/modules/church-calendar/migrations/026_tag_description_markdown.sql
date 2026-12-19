ALTER TABLE church_calendar_tag_definitions
  ADD COLUMN description_markdown TEXT,
  ADD CONSTRAINT church_calendar_tag_description_markdown_check
    CHECK (description_markdown IS NULL OR char_length(description_markdown) BETWEEN 1 AND 500);

CREATE TRIGGER church_calendar_tag_description_markdown_refresh
BEFORE UPDATE OF description ON church_calendar_tag_definitions
FOR EACH ROW EXECUTE FUNCTION clear_stale_calendar_description_markdown();
