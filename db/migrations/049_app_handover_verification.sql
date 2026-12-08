ALTER TABLE app_handover_archives
  ADD COLUMN destination_checks jsonb,
  ADD COLUMN destination_verified_at timestamptz,
  ADD CONSTRAINT app_handover_destination_verification_complete
    CHECK ((destination_checks IS NULL) = (destination_verified_at IS NULL));
