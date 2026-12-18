CREATE UNIQUE INDEX website_native_content_draft_slug
  ON website_native_content_presentation(department_id,(draft->>'slug')) WHERE draft ? 'slug';
CREATE UNIQUE INDEX website_native_content_published_slug
  ON website_native_content_presentation(department_id,(published->>'slug')) WHERE published ? 'slug';

CREATE TABLE website_native_content_slug_aliases (
  department_id uuid NOT NULL,
  slug text NOT NULL CHECK (length(slug) BETWEEN 1 AND 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind text NOT NULL,
  content_id uuid NOT NULL,
  PRIMARY KEY (department_id,slug),
  FOREIGN KEY (department_id,kind,content_id) REFERENCES website_native_content_presentation(department_id,kind,content_id) ON DELETE CASCADE
);
