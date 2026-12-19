CREATE TABLE church_calendar_website_customizations (
  department_id UUID NOT NULL REFERENCES church_calendar_website_settings(department_id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL,
  original_start TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  preview_title TEXT CHECK (
    length(preview_title) BETWEEN 1 AND 160 AND preview_title=btrim(preview_title) AND preview_title !~ '[[:cntrl:]]'
  ),
  preview_text TEXT CHECK (
    length(preview_text) BETWEEN 1 AND 2000 AND preview_text=btrim(preview_text,E' \t\n')
    AND replace(replace(preview_text,chr(9),''),chr(10),'') !~ '[[:cntrl:]]'
  ),
  hidden BOOLEAN NOT NULL,
  PRIMARY KEY (department_id,appointment_id,original_start)
);
