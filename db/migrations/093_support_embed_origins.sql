CREATE TABLE support_embed_origins (
  project_id text PRIMARY KEY,
  revision integer NOT NULL CHECK (revision > 0),
  origins jsonb NOT NULL CHECK (jsonb_typeof(origins) = 'array')
);
