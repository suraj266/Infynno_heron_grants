-- The primary key allows one payment per application.
CREATE TABLE payments (
  org_id                  BIGINT UNSIGNED NOT NULL,
  application_id          BIGINT UNSIGNED NOT NULL,
  reference               VARCHAR(100) COLLATE utf8mb4_0900_bin NOT NULL,
  bank_account_id         BIGINT UNSIGNED NULL COMMENT 'The exact account version the Admin was shown',
  recorded_by_user_id     BIGINT UNSIGNED NULL,
  recorded_by_api_key_id  BIGINT UNSIGNED NULL,
  paid_at                 DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (org_id, application_id),
  KEY ix_payments_bank_account (org_id, bank_account_id),
  KEY ix_payments_user (org_id, recorded_by_user_id),
  KEY ix_payments_api_key (org_id, recorded_by_api_key_id),
  KEY ix_payments_paid (org_id, paid_at),
  CONSTRAINT fk_payments_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_payments_bank_account FOREIGN KEY (org_id, bank_account_id) REFERENCES applicant_bank_accounts (org_id, id),
  CONSTRAINT fk_payments_user FOREIGN KEY (org_id, recorded_by_user_id) REFERENCES users (org_id, id),
  CONSTRAINT fk_payments_api_key FOREIGN KEY (org_id, recorded_by_api_key_id) REFERENCES api_keys (org_id, id),
  CONSTRAINT ck_payments_one_actor CHECK ((recorded_by_user_id IS NULL) <> (recorded_by_api_key_id IS NULL))
) ENGINE = InnoDB;
