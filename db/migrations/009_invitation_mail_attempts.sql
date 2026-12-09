CREATE TABLE invitation_mail_attempts (
  id text PRIMARY KEY,
  invitation_id text NOT NULL REFERENCES invitations(id) ON DELETE CASCADE
);
