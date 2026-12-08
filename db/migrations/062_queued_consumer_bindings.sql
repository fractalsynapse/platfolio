CREATE INDEX spoke_service_requests_consumer_work ON spoke_service_requests (installation_id, id)
  WHERE direction = 'outgoing'
    AND COALESCE(document #>> '{consumerWork,revoke,state}', document #>> '{consumerWork,bind,state}') = 'queued';
