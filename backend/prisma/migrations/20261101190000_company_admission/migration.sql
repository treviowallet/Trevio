-- Existing companies intentionally remain PENDING. No historical funds or rows change.
CREATE TYPE trevio."CompanyAccessStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');
ALTER TYPE trevio."OutboxKind" ADD VALUE 'COMPANY_NOTIFICATION';
ALTER TABLE trevio.companies
  ADD COLUMN access_status trevio."CompanyAccessStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN access_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN contact_email VARCHAR(320),
  ADD CONSTRAINT company_access_version_positive CHECK (access_version > 0);
