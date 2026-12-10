CREATE TABLE people_website_public_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  page_id UUID NOT NULL UNIQUE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title = btrim(title)),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  show_email BOOLEAN NOT NULL DEFAULT FALSE,
  show_phone BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE people_website_cards (
  department_id UUID NOT NULL REFERENCES people_website_public_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  contact_id UUID,
  revision INTEGER NOT NULL CHECK (revision > 0),
  first_name TEXT,
  last_name TEXT,
  role_title TEXT NOT NULL DEFAULT '' CHECK (length(role_title) <= 120),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  email TEXT CHECK (length(email) <= 254),
  phone TEXT CHECK (length(phone) <= 40),
  show_email BOOLEAN NOT NULL DEFAULT FALSE,
  show_phone BOOLEAN NOT NULL DEFAULT FALSE,
  manual_consent_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  PRIMARY KEY (department_id, id),
  UNIQUE (department_id, contact_id),
  FOREIGN KEY (contact_id, department_id) REFERENCES contacts(id, department_id) ON DELETE CASCADE,
  CHECK (
    (contact_id IS NULL AND first_name IS NOT NULL AND last_name IS NOT NULL
      AND length(first_name) BETWEEN 1 AND 80 AND first_name = btrim(first_name)
      AND length(last_name) BETWEEN 1 AND 80 AND last_name = btrim(last_name))
    OR (contact_id IS NOT NULL AND first_name IS NULL AND last_name IS NULL AND email IS NULL AND phone IS NULL
      AND manual_consent_at IS NULL)
  ),
  CHECK (published_at IS NULL OR contact_id IS NOT NULL OR manual_consent_at IS NOT NULL)
);

CREATE INDEX people_website_cards_published_idx
  ON people_website_cards(department_id, id)
  WHERE published_at IS NOT NULL;

CREATE INDEX people_website_publication_consent_idx
  ON people_record_consents(department_id, contact_id, captured_at DESC, created_at DESC, id DESC)
  WHERE lower(btrim(purpose)) = 'website publication';
