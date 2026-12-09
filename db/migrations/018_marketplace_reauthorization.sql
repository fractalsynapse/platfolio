ALTER TABLE marketplace_links
  ADD COLUMN reauthorization_id uuid,
  ADD COLUMN reauthorization_owner text,
  ADD COLUMN reauthorization_key text,
  ADD COLUMN reauthorization_expires_at timestamptz,
  ADD CONSTRAINT marketplace_reauthorization_fields CHECK (
    num_nonnulls(reauthorization_id, reauthorization_owner, reauthorization_key, reauthorization_expires_at) IN (0, 4)
  );
