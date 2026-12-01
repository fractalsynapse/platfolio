DROP INDEX marketplace_release_updates_pending;

CREATE UNIQUE INDEX marketplace_release_updates_pending
  ON marketplace_release_updates (instance_id, environment)
  WHERE record -> 'operation' ->> 'state' = 'recorded'
    AND NOT (record -> 'operation' ? 'cancelledAt');
