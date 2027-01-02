-- Hub directory branding follows the team, independently of the hosting provider.
CREATE TABLE workspace_logos (
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  spoke_id text NOT NULL,
  revision text NOT NULL,
  logo text CHECK (octet_length(logo) <= 1398140),
  PRIMARY KEY (team_id, spoke_id)
);
