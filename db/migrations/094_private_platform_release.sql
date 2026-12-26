-- Preserve the existing listing visibility while allowing one spoke to rehearse an acquired update.
ALTER TABLE marketplace_release_metadata
  ADD COLUMN preview_spoke_id uuid,
  ADD CONSTRAINT marketplace_release_preview_scope
  CHECK (preview_spoke_id IS NULL OR id LIKE 'release-staging-%');

UPDATE marketplace_release_metadata AS release
SET preview_spoke_id = listing.preview_spoke_id
FROM marketplace_listing_metadata AS listing
WHERE listing.platform_id = release.platform_id
  AND listing.preview_spoke_id IS NOT NULL
  AND release.id LIKE 'release-staging-%';
