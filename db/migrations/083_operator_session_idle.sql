-- Adopt the idle policy for existing browser sessions without forcing an upgrade-time sign-in.
UPDATE web_session_records
SET expires_at = LEAST(expires_at, now() + interval '7 days')
WHERE kind = 'session' AND expires_at > now();
