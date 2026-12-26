-- Preview releases remain drafts in public reads and publisher visibility changes.
ALTER TABLE marketplace_listing_metadata
  ADD COLUMN preview_spoke_id uuid,
  ADD CONSTRAINT marketplace_listing_preview_scope
  CHECK (preview_spoke_id IS NULL OR visibility = 'draft');
