CREATE INDEX spoke_service_requests_placement ON spoke_service_requests (app_id, environment)
  WHERE document->>'placement' IN ('placing', 'placed', 'revoking');
