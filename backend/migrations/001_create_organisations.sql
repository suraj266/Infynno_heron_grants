CREATE TABLE organisations (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                  VARCHAR(200)    NOT NULL,
  timezone              VARCHAR(64)     NOT NULL DEFAULT 'Europe/London',
  currency              CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'GBP',
  default_closing_time  TIME            NOT NULL DEFAULT '17:00:00',
  version               INT UNSIGNED    NOT NULL DEFAULT 1,
  created_at            DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE = InnoDB;
