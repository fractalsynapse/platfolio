ALTER TABLE marketplace_maintenance
  ADD COLUMN revision text NOT NULL DEFAULT 'initial',
  ADD COLUMN revoked boolean NOT NULL DEFAULT false;
