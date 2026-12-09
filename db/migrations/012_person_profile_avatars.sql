ALTER TABLE person_profiles
  ADD COLUMN avatar_id text UNIQUE CHECK (avatar_id ~ '^[a-f0-9]{64}$'),
  ADD COLUMN avatar_image bytea CHECK (octet_length(avatar_image) <= 1048576),
  ADD CONSTRAINT person_avatar_pair CHECK ((avatar_id IS NULL) = (avatar_image IS NULL));
