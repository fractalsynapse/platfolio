ALTER TABLE integration_artifacts ADD COLUMN candidate jsonb;
CREATE UNIQUE INDEX integration_candidate_receipt ON integration_artifacts ((candidate->>'receiptId'))
  WHERE candidate IS NOT NULL;
CREATE INDEX integration_candidate_reviews ON integration_submissions (release_id)
  WHERE record->'release' ? 'candidate';
