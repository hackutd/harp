#!/bin/bash
# Keep LF line endings: PostgreSQL runs this script inside its Linux container.
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    CREATE DATABASE supertokens;
    GRANT ALL PRIVILEGES ON DATABASE supertokens TO $POSTGRES_USER;
EOSQL
