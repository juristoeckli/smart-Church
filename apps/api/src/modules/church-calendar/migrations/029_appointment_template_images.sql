CREATE UNIQUE INDEX church_calendar_templates_department_and_id_idx
  ON church_calendar_appointment_templates(department_id,id);

CREATE TABLE church_calendar_appointment_template_images (
  template_id UUID PRIMARY KEY,
  department_id UUID NOT NULL,
  filename TEXT NOT NULL CHECK (length(filename) BETWEEN 1 AND 180),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/gif','image/webp')),
  content BYTEA NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 1048576),
  image_metadata JSONB NOT NULL DEFAULT '{"altText":"","credit":"","sourceUrl":"","focalX":50,"focalY":50,"aiGenerated":false}'::JSONB
    CHECK (jsonb_typeof(image_metadata)='object'),
  revision UUID NOT NULL DEFAULT gen_random_uuid(),
  FOREIGN KEY (department_id,template_id)
    REFERENCES church_calendar_appointment_templates(department_id,id) ON DELETE CASCADE
);

CREATE INDEX church_calendar_template_images_department_idx
  ON church_calendar_appointment_template_images(department_id);
