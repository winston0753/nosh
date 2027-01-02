#!/usr/bin/env bash
# The local API and its throwaway database, for the browser tests of the server source.
#
#   local-api.sh run      prepare the database, then run the API in this terminal (Playwright does this)
#   local-api.sh start    the same in the background; the log is e2e/.run/api.log
#   local-api.sh stop     stop what `start` started; PostgreSQL itself is never stopped
#   local-api.sh status   whether the API answers
#
# Settings: E2E_DATABASE_URL (default below) and E2E_API_PORT (8152).
# Every setting of the API is given here, so services/api/.env and your shell cannot point it anywhere else.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
api="$(cd "$here/../../../../services/api" && pwd)"
run="$here/../.run"
port="${E2E_API_PORT:-8152}"
pidfile="$run/api.pid"

export DATABASE_URL="${E2E_DATABASE_URL:-postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_test_e2e}"
export APP_ENVIRONMENT=test AUTH_LOCAL_DEV=true OFFERING_PUBLISHABLE_SOURCES=mealme OFFERING_EXPIRY_GRACE_DAYS=0
export SUPABASE_URL= SUPABASE_JWT_SECRET= SUPABASE_SERVICE_ROLE_KEY= CORS_ORIGINS= PILOT_END_DATE=
export PYTHONPATH="$api:$here" PYTHONDONTWRITEBYTECODE=1

alive() { [[ -f "$pidfile" ]] && kill -0 "$(cat "$pidfile")" 2>/dev/null; }
healthy() { curl -fsS --noproxy 127.0.0.1 "http://127.0.0.1:$port/health/ready" >/dev/null 2>&1; }

prepare() {
  (cd "$api" && uv sync --frozen --group dev --quiet)
  # On a computer with its own PostgreSQL (no Docker): start it if it is down. It may be shared, so it stays up.
  if [[ -z "${E2E_DATABASE_URL:-}" && "$(id -u)" == 0 ]] && command -v pg_ctlcluster >/dev/null; then
    pg_ctlcluster 16 main start 2>/dev/null || true
    for _ in {1..20}; do pg_isready -q -h localhost && break; sleep 0.5; done
    su postgres -c "psql -qAt" <<'SQL'
DO $$ BEGIN
  CREATE ROLE nosh LOGIN SUPERUSER PASSWORD 'nosh_dev';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
SQL
  fi
  "$api/.venv/bin/python" "$here/prepare.py"
}

# Away from services/api, so that its .env is not read.
serve() { cd "$here" && exec "$api/.venv/bin/uvicorn" api:app --host 127.0.0.1 --port "$port" --no-access-log; }

case "${1:-}" in
  run)
    prepare
    serve
    ;;
  start)
    if alive; then echo "Already running (process $(cat "$pidfile"))."; exit 0; fi
    if healthy; then echo "Something else answers on port $port." >&2; exit 1; fi
    mkdir -p "$run"
    prepare
    (serve) >"$run/api.log" 2>&1 &
    echo $! >"$pidfile"
    for _ in {1..60}; do
      if healthy; then echo "The API is at http://127.0.0.1:$port (log: $run/api.log)"; exit 0; fi
      alive || break
      sleep 0.5
    done
    tail -20 "$run/api.log" >&2
    exit 1
    ;;
  stop)
    if alive; then kill "$(cat "$pidfile")"; echo "Stopped."; else echo "Not running."; fi
    rm -f "$pidfile"
    ;;
  status)
    if healthy; then echo "The API answers on port $port."; else echo "No answer on port $port."; exit 1; fi
    ;;
  *)
    sed -n '2,11s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"
    exit 2
    ;;
esac
