ALTER TABLE people_website_public_settings
  ADD COLUMN show_portraits BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE people_website_portraits (
  department_id UUID NOT NULL,
  card_id UUID NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png','image/jpeg','image/webp')),
  content BYTEA NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 1048576),
  alt_text TEXT NOT NULL DEFAULT '' CHECK (length(alt_text)<=300 AND alt_text=btrim(alt_text) AND alt_text !~ '[[:cntrl:]]'),
  credit TEXT NOT NULL DEFAULT '' CHECK (length(credit)<=120 AND credit=btrim(credit) AND credit !~ '[[:cntrl:]]'),
  PRIMARY KEY (department_id,card_id),
  FOREIGN KEY (department_id,card_id) REFERENCES people_website_cards(department_id,id) ON DELETE CASCADE
);
