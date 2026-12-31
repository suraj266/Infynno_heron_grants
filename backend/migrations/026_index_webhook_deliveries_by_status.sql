-- The page of failures shows the deliveries that failed, for all webhooks of an organisation
-- together. Almost all deliveries arrive, so without this MySQL would read far too many.
ALTER TABLE webhook_deliveries
  ADD KEY ix_deliveries_status (org_id, status, id);
