CREATE INDEX spoke_service_requests_successor_work ON spoke_service_requests (installation_id, id)
  WHERE direction = 'outgoing' AND document #>> '{successorWork,state}' = 'queued';
