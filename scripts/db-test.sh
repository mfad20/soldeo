#!/usr/bin/env bash
# Recrée une base de test, applique la simulation Supabase puis toutes les migrations,
# et lance les tests pgTAP. Variables : PGHOST, PGPORT, PGUSER (défaut : socket local).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${SOLDEO_TEST_DB:-soldeo_test}"
export PGHOST="${PGHOST:-/var/lib/soldeo-pg}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

dropdb --if-exists "$DB" >/dev/null
createdb "$DB"
"${PSQL[@]}" -f tests/sql/_supabase_shim.sql >/dev/null
for f in supabase/migrations/*.sql; do
  "${PSQL[@]}" -f "$f" >/dev/null || { echo "Échec de la migration $f" >&2; exit 1; }
done
"${PSQL[@]}" -c 'create schema if not exists tap; create extension if not exists pgtap schema tap; grant usage on schema tap to anon, authenticated, service_role; grant execute on all functions in schema tap to anon, authenticated, service_role; grant temp on database "'$DB'" to anon, authenticated, service_role' >/dev/null
"${PSQL[@]}" -f tests/sql/_helpers.sql >/dev/null
echo "Migrations appliquées sur $DB."
if [ "${1:-}" != "--no-tests" ]; then
  pg_prove -d "$DB" tests/sql/[0-9]*.sql
fi
