CREATE TABLE installation_legal_contact (
  installation_id UUID PRIMARY KEY REFERENCES installations(id) ON DELETE CASCADE,
  legal_entity_name TEXT NOT NULL DEFAULT '',
  legal_address_line TEXT NOT NULL DEFAULT '',
  legal_postal_code TEXT NOT NULL DEFAULT '',
  legal_city TEXT NOT NULL DEFAULT '',
  legal_country TEXT NOT NULL DEFAULT '',
  legal_contact_email TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
