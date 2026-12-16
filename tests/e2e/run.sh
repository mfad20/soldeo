#!/usr/bin/env bash
# Tests de bout en bout : application construite + PostgREST + Edge Functions (Deno) + Chromium.
# Prérequis : PostgreSQL local (voir docs/INSTALLATION.md), binaire PostgREST (POSTGREST), Deno (DENO).
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${SOLDEO_E2E_DB:-soldeo_e2e}"
PORT_PG="${PGPORT:-54329}"
POSTGREST="${POSTGREST:-postgrest}"
DENO="${DENO:-deno}"
export JWT_SECRET="${JWT_SECRET:-secret-du-banc-de-test-e2e-0123456789abcdef}"
export GATEWAY_PORT=4300 PGRST_PORT=3001 FUNCS_PORT=4310
export SOLDEO_FN_DB_URL="postgres://${PGUSER:-postgres}@127.0.0.1:$PORT_PG/$DB"
WORK="$(mktemp -d)"
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$WORK"; }
trap cleanup EXIT

SOLDEO_TEST_DB="$DB" ./scripts/db-test.sh --no-tests >/dev/null
psql -q -d "$DB" -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit password 'authenticator';
  end if;
end $$;
grant anon, authenticated to authenticator;
SQL

cat > "$WORK/postgrest.conf" <<CONF
db-uri = "postgres://authenticator:authenticator@127.0.0.1:$PORT_PG/$DB"
db-schemas = "public"
db-extra-search-path = "public, extensions"
db-anon-role = "anon"
jwt-secret = "$JWT_SECRET"
server-port = $PGRST_PORT
CONF
"$POSTGREST" "$WORK/postgrest.conf" >"$WORK/postgrest.log" 2>&1 & pids+=($!)
"$DENO" run --config supabase/functions/deno.json --allow-env --allow-net --allow-read tests/e2e/functions-server.ts >"$WORK/functions.log" 2>&1 & pids+=($!)

VITE_SUPABASE_URL="http://localhost:$GATEWAY_PORT" VITE_SUPABASE_PUBLISHABLE_KEY="sb_publishable_banc_de_test" \
  VITE_APP_ENV=development npx vite build --outDir "$WORK/dist" >/dev/null
DIST="$WORK/dist" node tests/e2e/gateway.mjs >"$WORK/gateway.log" 2>&1 & pids+=($!)

for _ in $(seq 1 60); do
  curl -sf "http://127.0.0.1:$PGRST_PORT/" >/dev/null 2>&1 && curl -s "http://127.0.0.1:$FUNCS_PORT/" >/dev/null 2>&1 \
    && curl -sf "http://127.0.0.1:$GATEWAY_PORT/" >/dev/null 2>&1 && break
  sleep 0.5
done
status=0
SHOTS="${E2E_SHOTS:-}" node tests/e2e/scenario.mjs || status=$?
if [ "$status" -ne 0 ]; then echo "--- postgrest"; tail -20 "$WORK/postgrest.log"; echo "--- functions"; tail -20 "$WORK/functions.log"; fi
exit "$status"
