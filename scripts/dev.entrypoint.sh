#!/bin/sh
# Keep LF line endings: this script runs inside the Linux development container.
set -e

echo "Running migrations..."
migrate -path="./cmd/migrate/migrations" -database="$DB_ADDR" up
echo "Migrations done."

exec air
