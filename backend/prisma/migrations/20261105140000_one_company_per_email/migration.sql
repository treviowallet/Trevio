-- No company is deleted or automatically approved by this migration.
ALTER TABLE trevio.companies ADD CONSTRAINT companies_contact_email_normalized
  CHECK (contact_email IS NULL OR contact_email = lower(btrim(contact_email)));
CREATE UNIQUE INDEX companies_contact_email_key ON trevio.companies(contact_email);
