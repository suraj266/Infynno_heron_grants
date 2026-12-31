#!/bin/bash
# Saves the files of S3 every time they change, until the container stops.
#
# The AWS tool behind save-files.sh needs about a second of processor time just to start. So this
# asks S3 for its list of files instead, which takes a few milliseconds, and only starts the tool
# when the list is a new one. It holds the time and checksum of each file. Real S3 would return at
# most 1,000 files, but LocalStack returns as many as it is asked for.
set -uo pipefail

saved=''
while sleep 3; do
  # Read before saving: a file that arrives in between is then a change in the next round.
  files=$(curl -sf "http://127.0.0.1:4566/$S3_BUCKET?list-type=2&max-keys=1000000" | sha256sum) || continue
  [ "$files" = "$saved" ] && continue
  save-files.sh && saved=$files
done
