CREATE TABLE knowledge_publisher_grants (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  source_installation_id text NOT NULL,
  source_origin text NOT NULL,
  credential_digest text NOT NULL UNIQUE,
  request_key text NOT NULL,
  revoked_at timestamptz,
  UNIQUE (team_id, request_key)
);
CREATE UNIQUE INDEX knowledge_one_active_publisher_grant
  ON knowledge_publisher_grants (team_id, source_installation_id) WHERE revoked_at IS NULL;

CREATE TABLE knowledge_listings (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  source_installation_id text NOT NULL,
  source_origin text NOT NULL,
  source_collection_id text NOT NULL,
  UNIQUE (team_id, source_installation_id, source_collection_id)
);

CREATE TABLE knowledge_publications (
  id text PRIMARY KEY,
  listing_id text NOT NULL REFERENCES knowledge_listings(id),
  release_id text NOT NULL UNIQUE,
  source_release_id text NOT NULL,
  grant_id text NOT NULL REFERENCES knowledge_publisher_grants(id),
  input jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('awaiting_artifact', 'verifying', 'published', 'failed', 'withdrawn')),
  pending_xml bytea CHECK (octet_length(pending_xml) BETWEEN 1 AND 8388608),
  lease_id text,
  ready_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  location jsonb,
  failure text,
  UNIQUE (listing_id, source_release_id),
  CHECK ((status = 'verifying') = (pending_xml IS NOT NULL)),
  CHECK (status <> 'published' OR (published_at IS NOT NULL AND location IS NOT NULL))
);
CREATE INDEX knowledge_publications_pending ON knowledge_publications (ready_at, id) WHERE status = 'verifying';
CREATE INDEX knowledge_publications_current ON knowledge_publications (listing_id, published_at DESC, release_id DESC)
  WHERE status = 'published';


CREATE TABLE knowledge_publication_requests (
  grant_id text NOT NULL REFERENCES knowledge_publisher_grants(id),
  request_key text NOT NULL,
  publication_id text NOT NULL REFERENCES knowledge_publications(id),
  PRIMARY KEY (grant_id, request_key)
);
