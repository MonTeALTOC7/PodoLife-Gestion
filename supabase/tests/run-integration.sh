#!/usr/bin/env bash
# Pruebas de integración contra la pila LOCAL de Supabase (Docker).
# Reinicia la base local (aplica todas las migraciones) y ejecuta tests/integration.
# Nunca usa el proyecto en la nube: las claves provienen de `supabase status` local.
set -euo pipefail
cd "$(dirname "$0")/../.."

if ! npx supabase status >/dev/null 2>&1; then
  echo "Iniciando la pila local de Supabase…"
  npx supabase start -x storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
fi
npx supabase db reset --local >/dev/null
echo "✓ Migraciones aplicadas sobre base local limpia"

STATUS="$(npx supabase status -o env 2>/dev/null)"
value() { printf '%s\n' "$STATUS" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p"; }
SUPABASE_URL="$(value API_URL)"
SUPABASE_PUBLISHABLE_KEY="$(value PUBLISHABLE_KEY)"
SUPABASE_SECRET_KEY="$(value SECRET_KEY)"
if [[ -z "$SUPABASE_PUBLISHABLE_KEY" ]]; then SUPABASE_PUBLISHABLE_KEY="$(value ANON_KEY)"; fi
if [[ -z "$SUPABASE_SECRET_KEY" ]]; then SUPABASE_SECRET_KEY="$(value SERVICE_ROLE_KEY)"; fi
export SUPABASE_URL SUPABASE_PUBLISHABLE_KEY SUPABASE_SECRET_KEY
unset SUPABASE_SERVICE_ROLE_KEY

case "$SUPABASE_URL" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "La URL no es local; se cancela." >&2; exit 1 ;;
esac

npx vitest run --config vitest.integration.config.ts "$@"
