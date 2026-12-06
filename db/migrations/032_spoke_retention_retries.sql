CREATE TABLE spoke_release_retention_retries (
  operation_id uuid NOT NULL REFERENCES spoke_release_retention(id) ON DELETE CASCADE,
  request_digest text NOT NULL,
  PRIMARY KEY (operation_id, request_digest)
);
