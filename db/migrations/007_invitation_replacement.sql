ALTER TABLE invitations ADD COLUMN replaces_id text REFERENCES invitations(id);
