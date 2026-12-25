#!/usr/bin/env bash
# Prépare l'environnement de développement et de test sur Linux (Ubuntu/Debian), sans Docker :
# PostgreSQL 16 + pgTAP, Deno, PostgREST et la CLI Supabase (outils dans .tools/, ignoré par Git).
# Idempotent : relancer le script redémarre simplement PostgreSQL s'il est arrêté.
# Usage : ./scripts/dev-env.sh   puis copier les lignes « export » affichées à la fin.
set -euo pipefail
cd "$(dirname "$0")/.."
PGDIR="${SOLDEO_PG_DIR:-/var/lib/soldeo-pg}"
PORT="${SOLDEO_PG_PORT:-54329}"
PGBIN=/usr/lib/postgresql/16/bin
TOOLS="$PWD/.tools"
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
as_pg() { if [ "$(id -u)" -eq 0 ]; then runuser -u postgres -- "$@"; else sudo -u postgres "$@"; fi; }

# 1. PostgreSQL 16 et pgTAP
if [ ! -x "$PGBIN/pg_ctl" ] || ! command -v pg_prove >/dev/null; then
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq postgresql-16 postgresql-16-pgtap libtap-parser-sourcehandler-pgtap-perl
fi
if [ ! -f "$PGDIR/data/PG_VERSION" ]; then
  $SUDO mkdir -p "$PGDIR" && $SUDO chown postgres:postgres "$PGDIR"
  as_pg "$PGBIN/initdb" -D "$PGDIR/data" -U postgres --auth=trust >/dev/null
fi
if ! as_pg "$PGBIN/pg_ctl" -D "$PGDIR/data" status >/dev/null 2>&1; then
  as_pg "$PGBIN/pg_ctl" -D "$PGDIR/data" -o "-p $PORT -k $PGDIR" -l "$PGDIR/log.txt" -w start >/dev/null
fi

# 2. Deno et CLI Supabase (paquets npm officiels), PostgREST (binaire officiel GitHub)
mkdir -p "$TOOLS"
[ -x "$TOOLS/node_modules/.bin/deno" ] || npm install --silent --prefix "$TOOLS" deno@2 supabase@latest
if [ ! -x "$TOOLS/postgrest" ]; then
  curl -sSL https://github.com/PostgREST/postgrest/releases/download/v12.2.12/postgrest-v12.2.12-linux-static-x86-64.tar.xz \
    | tar -xJ -C "$TOOLS"
fi
[ -d node_modules ] || npm install --silent

cat <<OUT
Environnement prêt. À exporter dans le terminal :
export PGHOST=$PGDIR PGPORT=$PORT PGUSER=postgres
export DENO=$TOOLS/node_modules/.bin/deno POSTGREST=$TOOLS/postgrest SUPABASE=$TOOLS/node_modules/.bin/supabase
Puis : npm run check && npm run test:functions && npm run test:e2e
OUT
