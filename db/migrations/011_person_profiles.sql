CREATE TABLE person_profiles (
  person_id text PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  profile jsonb NOT NULL,
  revision integer NOT NULL CHECK (revision >= 1)
);

CREATE TABLE person_profile_mutations (
  id text PRIMARY KEY,
  person_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  request_hash text NOT NULL,
  result jsonb NOT NULL
);
