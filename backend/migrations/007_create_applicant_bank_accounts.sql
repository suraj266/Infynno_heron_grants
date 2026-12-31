-- One row per change; the highest version is the current account.
-- The IBAN is encrypted by the application before it gets here.
CREATE TABLE applicant_bank_accounts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id              BIGINT UNSIGNED NOT NULL,
  applicant_id        BIGINT UNSIGNED NOT NULL,
  version             INT UNSIGNED    NOT NULL,
  iban_encrypted      VARBINARY(255)  NOT NULL,
  encryption_key_id   VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_user_id  BIGINT UNSIGNED NOT NULL,
  created_at          DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bank_accounts_version (org_id, applicant_id, version),
  UNIQUE KEY uq_bank_accounts_org_id (org_id, id),
  KEY ix_bank_accounts_creator (org_id, created_by_user_id),
  CONSTRAINT fk_bank_accounts_applicant FOREIGN KEY (org_id, applicant_id) REFERENCES applicants (org_id, id),
  CONSTRAINT fk_bank_accounts_creator FOREIGN KEY (org_id, created_by_user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;
