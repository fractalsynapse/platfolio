ALTER TABLE marketplace_release_metadata
  ADD COLUMN approved_projection_digest text CHECK (approved_projection_digest ~ '^sha256:[a-f0-9]{64}$'),
  ADD COLUMN approved_recipe_digest text CHECK (approved_recipe_digest ~ '^sha256:[a-f0-9]{64}$'),
  ADD CONSTRAINT marketplace_release_review_digests
    CHECK ((approved_projection_digest IS NULL) = (approved_recipe_digest IS NULL));
