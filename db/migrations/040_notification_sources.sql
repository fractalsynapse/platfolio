ALTER TABLE notification_signals ALTER COLUMN team_id DROP NOT NULL;
ALTER TABLE notification_signals ADD CONSTRAINT notification_signal_scope CHECK (
  (team_id IS NULL AND document ->> 'kind' = 'release_published' AND document ? 'listingId') OR
  (team_id IS NOT NULL AND NOT (document ? 'listingId'))
);
CREATE INDEX notification_spoke_alerts ON notification_signals (team_id, (document ->> 'spokeId'))
  WHERE NOT resolved AND document ? 'spokeId';
