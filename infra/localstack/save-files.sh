#!/bin/bash
# Copies new files from S3 to the volume. Files deleted from S3 are deleted there too, so this may
# only run after init-s3.sh has loaded the saved files.
set -euo pipefail

awslocal s3 sync "s3://$S3_BUCKET" "/backup/$S3_BUCKET" --delete --only-show-errors
