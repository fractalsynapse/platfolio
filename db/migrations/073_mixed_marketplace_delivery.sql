ALTER TABLE marketplace_release_metadata DROP CONSTRAINT marketplace_release_metadata_delivery_check;
ALTER TABLE marketplace_release_metadata ADD CONSTRAINT marketplace_release_metadata_delivery_check
  CHECK (delivery IN ('source', 'hub_registry', 'public_upstream', 'private_proxy', 'mixed'));
