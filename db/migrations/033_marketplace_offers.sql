CREATE TABLE marketplace_offers (
  id uuid PRIMARY KEY,
  seller_team_id text NOT NULL REFERENCES teams(id),
  target jsonb NOT NULL,
  project_id text GENERATED ALWAYS AS (coalesce(target ->> 'projectId', target -> 'release' ->> 'platformId')) STORED NOT NULL
);

CREATE INDEX marketplace_offers_project ON marketplace_offers (project_id, id);

CREATE TABLE marketplace_offer_revisions (
  offer_id uuid NOT NULL REFERENCES marketplace_offers(id),
  revision integer NOT NULL CHECK (revision > 0),
  terms jsonb NOT NULL,
  PRIMARY KEY (offer_id, revision)
);
