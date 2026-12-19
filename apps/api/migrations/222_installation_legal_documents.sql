-- Installation-specific public legal documents retain earlier revisions for review.
-- The newest revision of each kind determines what is presented to visitors.
CREATE TABLE installation_legal_document_versions (
  installation_id uuid NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('privacy', 'imprint')),
  revision integer NOT NULL CHECK (revision > 0),
  mode text NOT NULL CHECK (mode IN ('default', 'custom', 'external', 'hidden')),
  text text NOT NULL DEFAULT '' CHECK (length(text) <= 20000 AND octet_length(text) <= 80000),
  external_url text NOT NULL DEFAULT '' CHECK (length(external_url) <= 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid NOT NULL,
  PRIMARY KEY (installation_id, kind, revision),
  CHECK (kind <> 'privacy' OR mode <> 'hidden'),
  CHECK (mode <> 'custom' OR length(trim(text)) > 0),
  CHECK (mode <> 'external' OR external_url LIKE 'https://%')
);
