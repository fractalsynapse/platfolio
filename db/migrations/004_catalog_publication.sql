-- Public listing metadata and release visibility. Deployable descriptors remain in the release store.
CREATE TABLE marketplace_listing_metadata (
  platform_id text PRIMARY KEY REFERENCES marketplace_platforms (id) ON DELETE CASCADE,
  visibility text NOT NULL CHECK (visibility IN ('draft', 'published', 'unlisted', 'retired')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 1200),
  presentation jsonb CHECK (presentation IS NULL OR jsonb_typeof(presentation) = 'object'),
  published_at timestamptz,
  CHECK (visibility = 'draft' OR published_at IS NOT NULL)
);

CREATE TABLE marketplace_release_metadata (
  id text PRIMARY KEY,
  platform_id text NOT NULL,
  version text NOT NULL,
  published_at timestamptz NOT NULL,
  delivery text NOT NULL CHECK (delivery IN ('source', 'hub_registry', 'public_upstream', 'private_proxy')),
  compose_digest text CHECK (compose_digest IS NULL OR compose_digest ~ '^sha256:[a-f0-9]{64}$'),
  changes text CHECK (changes IS NULL OR char_length(changes) BETWEEN 1 AND 6000),
  withdrawn_at timestamptz,
  UNIQUE (platform_id, version),
  CHECK ((delivery = 'source') = (compose_digest IS NOT NULL)),
  FOREIGN KEY (platform_id, version) REFERENCES marketplace_platform_releases (platform_id, version) ON DELETE CASCADE
);
