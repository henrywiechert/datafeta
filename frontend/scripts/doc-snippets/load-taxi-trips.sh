#!/bin/bash
# Load NYC yellow taxi trips into ClickHouse for the large-dataset clip.
#
#   load-taxi-trips.sh 2014 2015       # whole years: 311 million trips, 4.2 GB to download
#   load-taxi-trips.sh 2015-01         # one month, for a test
#
# Source: TLC Trip Record Data, NYC Taxi & Limousine Commission.
# Creates nyc_taxi.yellow_trips. Running it again replaces the months it loads.
#
#   CLICKHOUSE_URL       default http://localhost:8123
#   CLICKHOUSE_USER      default "default"
#   CLICKHOUSE_PASSWORD  default empty
#   TAXI_DIR             where the downloads are kept, default ~/tmp/nyc-taxi
set -euo pipefail

URL=${CLICKHOUSE_URL:-http://localhost:8123}
TAXI_DIR=${TAXI_DIR:-$HOME/tmp/nyc-taxi}
SOURCE=https://d37ci6vzurychx.cloudfront.net/trip-data
TABLE=nyc_taxi.yellow_trips

[ $# -gt 0 ] || { sed -n '2,13p' "$0"; exit 1; }

months=()
for arg in "$@"; do
  case $arg in
    20[0-9][0-9]) for m in 01 02 03 04 05 06 07 08 09 10 11 12; do months+=("$arg-$m"); done ;;
    20[0-9][0-9]-[01][0-9]) months+=("$arg") ;;
    *) echo "Not a year or a month: $arg" >&2; exit 1 ;;
  esac
done

# The login goes through a config on a pipe, so that it does not show in the process list.
request() {
  curl -sS --fail-with-body "$@" -K <(
    printf 'header = "X-ClickHouse-User: %s"\n' "${CLICKHOUSE_USER:-default}"
    printf 'header = "X-ClickHouse-Key: %s"\n' "${CLICKHOUSE_PASSWORD:-}"
  )
}
query() { request "$URL/" --data-binary "$1"; }

query "CREATE DATABASE IF NOT EXISTS nyc_taxi"
query "CREATE TABLE IF NOT EXISTS $TABLE (
  pickup_time    DateTime('UTC'),
  dropoff_time   DateTime('UTC'),
  rate           LowCardinality(String),
  payment        LowCardinality(String),
  passengers     UInt8,
  distance_miles Float64,
  fare_usd       Float64,
  tip_usd        Float64,
  total_usd      Float64
) ENGINE = MergeTree PARTITION BY toYYYYMM(pickup_time) ORDER BY pickup_time"

mkdir -p "$TAXI_DIR"
echo "Downloading ${#months[@]} file(s) to $TAXI_DIR"
# An unfinished download keeps the name .part and is continued by the next run.
printf '%s\n' "${months[@]}" | xargs -P 4 -I{} bash -c '
  file="$1/yellow_tripdata_$2.parquet"
  [ -f "$file" ] && exit 0
  curl -sS --fail --retry 3 -C - -o "$file.part" "$3/yellow_tripdata_$2.parquet" && mv "$file.part" "$file"
' _ "$TAXI_DIR" {} "$SOURCE"

# Named columns only: others are empty in some months, which ClickHouse cannot read.
COLUMNS="tpep_pickup_datetime DateTime64(6, \\'UTC\\'), tpep_dropoff_datetime DateTime64(6, \\'UTC\\'), \
passenger_count Nullable(Int64), trip_distance Nullable(Float64), RatecodeID Nullable(Int64), \
payment_type Nullable(Int64), fare_amount Nullable(Float64), tip_amount Nullable(Float64), total_amount Nullable(Float64)"

for month in "${months[@]}"; do
  partition=${month/-/}
  # The raw data holds trips of 15 million miles and negative fares.
  insert="INSERT INTO $TABLE
    SELECT tpep_pickup_datetime, tpep_dropoff_datetime,
      transform(RatecodeID, [1, 2, 3, 4, 5, 6], ['Standard', 'JFK', 'Newark', 'Nassau or Westchester', 'Negotiated', 'Group ride'], 'Unknown'),
      transform(payment_type, [1, 2, 3, 4], ['Credit card', 'Cash', 'No charge', 'Dispute'], 'Unknown'),
      toUInt8(least(greatest(ifNull(passenger_count, 0), 0), 255)),
      assumeNotNull(trip_distance), assumeNotNull(fare_amount), ifNull(tip_amount, 0), ifNull(total_amount, 0)
    FROM input('$COLUMNS')
    WHERE toYYYYMM(tpep_pickup_datetime) = $partition
      AND trip_distance > 0 AND trip_distance <= 30
      AND fare_amount > 0 AND fare_amount <= 150
      AND total_amount > 0 AND total_amount <= 200
    FORMAT Parquet"
  query "ALTER TABLE $TABLE DROP PARTITION $partition"
  # The body is the statement, a line break and the file.
  { printf '%s\n' "$insert"; cat "$TAXI_DIR/yellow_tripdata_$month.parquet"; } | request "$URL/" -X POST -T -
  echo "$month  $(query "SELECT formatReadableQuantity(count()) FROM $TABLE WHERE toYYYYMM(pickup_time) = $partition")"
done

echo "Total: $(query "SELECT count() FROM $TABLE") trips in $TABLE"
