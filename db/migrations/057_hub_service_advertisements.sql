CREATE TABLE hub_service_advertisements (
  service_id text PRIMARY KEY,
  spoke_id uuid NOT NULL REFERENCES marketplace_links(installation_id),
  hub_team_id text NOT NULL REFERENCES teams(id),
  advertisement jsonb NOT NULL CHECK (jsonb_typeof(advertisement) = 'object'),
  published_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX hub_service_advertisements_spoke ON hub_service_advertisements (spoke_id);
