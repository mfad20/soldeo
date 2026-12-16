#!/usr/bin/env bash
# Tests des Edge Functions (Deno) contre une base locale recréée.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${SOLDEO_FN_DB:-soldeo_fn}"
SOLDEO_TEST_DB="$DB" ./scripts/db-test.sh --no-tests >/dev/null
DENO="${DENO:-deno}"
export SOLDEO_FN_DB_URL="${SOLDEO_FN_DB_URL:-postgres://${PGUSER:-postgres}@127.0.0.1:${PGPORT:-54329}/$DB}"
cd supabase/functions
"$DENO" check */index.ts
"$DENO" test --allow-env --allow-net --allow-read tests/
