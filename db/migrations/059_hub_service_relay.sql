CREATE TABLE hub_service_relay_keys (
  spoke_id uuid NOT NULL REFERENCES marketplace_links(installation_id),
  key_id text NOT NULL,
  public_key text NOT NULL,
  registry_digest text NOT NULL,
  request_digest text NOT NULL,
  current_key boolean NOT NULL,
  PRIMARY KEY (spoke_id, key_id),
  UNIQUE (spoke_id, registry_digest, request_digest)
);

CREATE UNIQUE INDEX hub_service_relay_current_key ON hub_service_relay_keys (spoke_id) WHERE current_key;

CREATE TABLE hub_service_relay_messages (
  id text PRIMARY KEY,
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  sender_spoke_id uuid NOT NULL,
  sender_key_id text NOT NULL,
  sender_grant_digest text NOT NULL,
  recipient_spoke_id uuid NOT NULL,
  recipient_key_id text NOT NULL,
  recipient_grant_digest text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('request', 'decision')),
  request_id text NOT NULL,
  service_id text NOT NULL REFERENCES hub_service_advertisements(service_id),
  contract_version text NOT NULL,
  ciphertext text CHECK (length(ciphertext) BETWEEN 64 AND 32768),
  intent_digest text NOT NULL,
  accepted_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > accepted_at),
  expires_at_wire text NOT NULL,
  acknowledged_at timestamptz,
  FOREIGN KEY (sender_spoke_id, sender_key_id) REFERENCES hub_service_relay_keys(spoke_id, key_id),
  FOREIGN KEY (recipient_spoke_id, recipient_key_id) REFERENCES hub_service_relay_keys(spoke_id, key_id),
  CHECK (sender_spoke_id <> recipient_spoke_id),
  CHECK (acknowledged_at IS NULL OR ciphertext IS NULL)
);

CREATE UNIQUE INDEX hub_service_relay_request ON hub_service_relay_messages (sender_spoke_id, request_id) WHERE purpose = 'request';
CREATE UNIQUE INDEX hub_service_relay_decision ON hub_service_relay_messages (recipient_spoke_id, request_id) WHERE purpose = 'decision';
CREATE INDEX hub_service_relay_inbox ON hub_service_relay_messages (recipient_spoke_id, recipient_grant_digest, sequence) WHERE ciphertext IS NOT NULL;
CREATE INDEX hub_service_relay_expiry ON hub_service_relay_messages (expires_at) WHERE ciphertext IS NOT NULL;
