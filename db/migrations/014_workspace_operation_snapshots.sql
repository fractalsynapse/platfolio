ALTER TABLE workspace_reviews ADD COLUMN operation jsonb;

UPDATE workspace_reviews AS review
SET operation = journal.document
FROM installation_journals AS journal
WHERE review.id = journal.id AND review.team_id = journal.team_id
  AND review.approval_id IS NOT NULL AND journal.document ? 'packageReleaseId';
