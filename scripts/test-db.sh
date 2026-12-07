#!/usr/bin/env bash
# Applies every migration to a fresh database and runs the SQL test suites.
# Usage: DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-db.sh
#
# Plain Postgres has no Supabase "auth" schema or roles, so supabase/tests/supabase_stub.sql
# creates minimal stand-ins first. The isolation tests also run unchanged against a real
# Supabase database (they roll back): psql "$URL" -f supabase/tests/tenant_isolation.sql
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to an admin connection string}"
DB="nexora_test_$$"
base="${DATABASE_URL%%\?*}"
query=""
[[ "$DATABASE_URL" == *\?* ]] && query="?${DATABASE_URL#*\?}"
TEST_URL="${base%/*}/$DB$query"

psql "$DATABASE_URL" -qX -v ON_ERROR_STOP=1 -c "create database $DB"
trap 'psql "$DATABASE_URL" -qX -c "drop database if exists $DB" >/dev/null' EXIT

psql "$TEST_URL" -qX -v ON_ERROR_STOP=1 -f supabase/tests/supabase_stub.sql
for f in supabase/migrations/*.sql; do
  echo "applying $f"
  psql "$TEST_URL" -qX -v ON_ERROR_STOP=1 -f "$f"
done
for f in supabase/tests/*.sql; do
  [[ "$f" == *supabase_stub.sql ]] && continue
  echo "running $f"
  out=$(psql "$TEST_URL" -qXt -v ON_ERROR_STOP=1 -f "$f" 2>&1) || { echo "$out" | grep -E "ERROR|FAIL"; exit 1; }
  echo "$out" | grep -E "PASSED"
done
