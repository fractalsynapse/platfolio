ALTER TABLE marketplace_listing_metadata
  ADD COLUMN visibility_revision text NOT NULL DEFAULT 'initial';
