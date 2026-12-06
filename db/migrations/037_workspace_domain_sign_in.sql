CREATE TABLE workspace_domain_sign_in (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  binding text NOT NULL CHECK (binding ~ '^[0-9a-f]{64}$')
);
