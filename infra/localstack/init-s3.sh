#!/bin/bash
# LocalStack runs this script when S3 is ready.
#
# The free version of LocalStack forgets every file when it restarts, while MySQL would still
# list the documents. So new files are copied to a volume within seconds (watch-files.sh) and when
# the container stops (entrypoint.sh), and loaded again here at the start. Real S3 doesn't need
# this. See docs/decisions/015-compose-and-pinned-images.md.
set -euo pipefail

mkdir -p "/backup/$S3_BUCKET"
awslocal s3 mb "s3://$S3_BUCKET"
awslocal s3 sync "/backup/$S3_BUCKET" "s3://$S3_BUCKET" --only-show-errors
touch /tmp/files-loaded

# Runs until the container stops. The output is dropped, because LocalStack waits for this script
# to close it before it reports being ready.
nohup watch-files.sh >/dev/null 2>&1 &
