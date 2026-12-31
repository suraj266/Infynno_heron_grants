CREATE TABLE webhook_endpoint_events (
  org_id       BIGINT UNSIGNED NOT NULL,
  endpoint_id  BIGINT UNSIGNED NOT NULL,
  event_type   ENUM('application.status_changed', 'application.awarded', 'application.disbursed') NOT NULL,
  PRIMARY KEY (org_id, endpoint_id, event_type),
  CONSTRAINT fk_webhook_events_endpoint FOREIGN KEY (org_id, endpoint_id) REFERENCES webhook_endpoints (org_id, id)
) ENGINE = InnoDB;
