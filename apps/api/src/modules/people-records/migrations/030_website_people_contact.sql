ALTER TABLE people_website_public_settings ADD COLUMN show_contact BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE people_website_sections ADD COLUMN hide_contact BOOLEAN NOT NULL DEFAULT FALSE;
