ALTER TABLE teams
  DROP CONSTRAINT teams_name_slug_check,
  ADD CONSTRAINT teams_name_slug_check CHECK (name ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  ADD COLUMN creation_hash text CHECK (creation_hash ~ '^[a-f0-9]{64}$'),
  ADD COLUMN profile jsonb,
  ADD COLUMN profile_revision integer NOT NULL DEFAULT 0;
