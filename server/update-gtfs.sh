#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
URL="https://webapps.regionofwaterloo.ca/api/grt-routes/api/staticfeeds/1"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
/usr/bin/curl -fsSL --max-time 60 -o "$TMP/gtfs.zip" "$URL"
unzip -q "$TMP/gtfs.zip" -d "$TMP/gtfs"
for f in stops.txt routes.txt trips.txt stop_times.txt calendar_dates.txt shapes.txt; do
  if [ ! -s "$TMP/gtfs/$f" ]; then
    echo "update-gtfs: $f is missing, keeping the old data"
    exit 1
  fi
done
mkdir -p data
rm -rf data/gtfs
mv "$TMP/gtfs" data/gtfs
echo "update-gtfs: schedule updated, covers:"
cut -d, -f2 data/gtfs/calendar_dates.txt | grep '^[0-9]' | sort -u | sed -n '1p;$p'
