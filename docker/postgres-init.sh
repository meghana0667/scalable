#!/bin/bash
# Creates profile_db and provision_db inside the same PostgreSQL instance.
# Each service gets its own database — satisfying the "own data store" requirement.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<-EOSQL
    CREATE DATABASE profile_db;
    CREATE DATABASE provision_db;
EOSQL
echo "Databases profile_db and provision_db created."
