-- The uploaded file and what was read from it. Kept apart from applications
-- because the text is large and lists never need it.
CREATE TABLE application_documents (
  org_id             BIGINT UNSIGNED NOT NULL,
  application_id     BIGINT UNSIGNED NOT NULL,
  storage_key        VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  original_filename  VARCHAR(255)    NOT NULL,
  size_bytes         INT UNSIGNED    NOT NULL,
  sha256             BINARY(32)      NOT NULL,
  extracted_text     MEDIUMTEXT      NULL,
  extracted_values   JSON            NULL COMMENT '{field: {value, confidence, sourceText, warning}} exactly as first read',
  extractor_version  SMALLINT UNSIGNED NULL,
  processing_error   VARCHAR(1000)   NULL,
  processed_at       DATETIME(3)     NULL,
  PRIMARY KEY (org_id, application_id),
  CONSTRAINT fk_documents_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT ck_documents_size CHECK (size_bytes BETWEEN 1 AND 10485760)
) ENGINE = InnoDB;
