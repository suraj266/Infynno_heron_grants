#!/bin/bash
# Starts LocalStack, and saves its files before it stops.
#
# LocalStack has its own scripts for stopping, but it runs them when S3 no longer answers.
set -uo pipefail

# Tells whether init-s3.sh has loaded the saved files. A restarted container still has the old one.
rm -f /tmp/files-loaded

docker-entrypoint.sh "$@" &
localstack=$!

stop() {
  # Before the files are loaded, S3 is still empty, and saving that would delete them all.
  [ -f /tmp/files-loaded ] && save-files.sh
  kill -TERM "$localstack"
}
trap stop TERM INT

# The first wait ends when the container is asked to stop, the second when LocalStack has stopped.
wait "$localstack"
wait "$localstack"
