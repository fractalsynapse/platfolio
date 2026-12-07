CREATE INDEX spoke_service_requests_successor_cutover ON spoke_service_requests (installation_id, id)
  WHERE direction = 'outgoing' AND document #>> '{successorCutover,state}' = 'queued';
