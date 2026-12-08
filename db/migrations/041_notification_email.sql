ALTER TABLE notification_inbox_items
  ADD COLUMN email_state text NOT NULL DEFAULT 'disabled'
    CHECK (email_state IN ('disabled', 'queued', 'sending', 'sent', 'failed')),
  ADD COLUMN email_due_at timestamptz,
  ADD COLUMN email_lease uuid,
  ADD COLUMN email_lease_until timestamptz,
  ADD CONSTRAINT notification_email_queue_shape CHECK (
    (email_state = 'queued') = (email_due_at IS NOT NULL)
    AND (email_lease IS NULL) = (email_lease_until IS NULL)
    AND (email_lease IS NULL OR email_state IN ('queued', 'sending'))
    AND (email_state <> 'sending' OR email_lease IS NOT NULL)
  );

CREATE INDEX notification_email_due ON notification_inbox_items (email_due_at, person_id)
  WHERE email_state = 'queued';
CREATE INDEX notification_email_leases ON notification_inbox_items (person_id, email_lease_until)
  WHERE email_lease IS NOT NULL;
