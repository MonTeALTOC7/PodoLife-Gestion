#!/usr/bin/env bash
# Aplica las migraciones en un PostgreSQL local efímero y ejecuta las pruebas SQL.
# Requiere los binarios de PostgreSQL (initdb, pg_ctl, psql). No usa el proyecto cloud.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
WORK="$(mktemp -d)"
PORT="${PGTEST_PORT:-54329}"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then
  chown postgres "$WORK"
  RUN_AS=(runuser -u postgres --)
fi

cleanup() {
  "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null

export PGOPTIONS="-c client_min_messages=warning"
PSQL=("$PG_BIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/supabase/tests/shim_supabase.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "→ migración $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done

status=0
for t in "$ROOT"/supabase/tests/test_*.sql; do
  if "${PSQL[@]}" -f "$t"; then
    echo "✓ $(basename "$t")"
  else
    echo "✗ $(basename "$t")"
    status=1
  fi
done
# Contrato importador (JS) ↔ función SQL: el documento generado por el extractor real se carga dos veces.
if command -v node >/dev/null 2>&1; then
  node "$ROOT/scripts/import/fixture-payload.ts" > "$WORK/payload.json"
  chmod a+r "$WORK/payload.json"
  if "${PSQL[@]}" -v payload="$(cat "$WORK/payload.json")" <<'SQL'
begin;
select set_config('app.payload', :'payload', true) is not null as payload_cargado \gset
set local role service_role;
do $$
declare
  first jsonb := public.admin_import_catalog(current_setting('app.payload')::jsonb);
  second jsonb := public.admin_import_catalog(current_setting('app.payload')::jsonb);
begin
  assert (first #>> '{items,inserted}')::int = 4, 'artículos: ' || first::text;
  assert (first #>> '{item_prices,inserted}')::int = 1, 'precios: ' || first::text;
  assert (first #>> '{staff_compensation,inserted}')::int = 2, 'compensación: ' || first::text;
  assert (first #>> '{commission_rules,inserted}')::int = 1, 'reglas: ' || first::text;
  assert (second #>> '{items,inserted}')::int = 0 and (second #>> '{items,updated}')::int = 0, 'idempotencia: ' || second::text;
end $$;
rollback;
SQL
  then
    echo "✓ contrato importador ↔ admin_import_catalog"
  else
    echo "✗ contrato importador ↔ admin_import_catalog"
    status=1
  fi
fi

exit $status
