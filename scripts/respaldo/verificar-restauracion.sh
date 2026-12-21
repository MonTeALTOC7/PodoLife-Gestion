#!/usr/bin/env bash
# Restaura un respaldo (esquema.sql, datos.sql y, si hace falta, usuarios.sql) en una base Supabase
# local y vacía, y comprueba que cada tabla tenga exactamente las filas del respaldo.
# Uso: verificar-restauracion.sh <directorio-del-respaldo> <url-postgres-local>
# Solo imprime nombres de tablas y conteos: nunca contenido.
set -euo pipefail
dir="$1"
db="$2"

# Filas por tabla según el respaldo: líneas entre «COPY esquema.tabla (...) FROM stdin;» y «\.».
conteos_respaldo() {
  awk '
    /^COPY [^ ]+ .*FROM stdin;$/ { t = $2; gsub(/"/, "", t); n = 0; dentro = 1; next }
    dentro && $0 == "\\." { print t, n; dentro = 0; next }
    dentro { n++ }
  ' "$@" | sort
}

archivos=("$dir/datos.sql")
# Si los datos no incluyen los usuarios de acceso, se cargan del volcado aparte.
if ! grep -q '^COPY "\?auth"\?\."\?users"\? ' "$dir/datos.sql"; then
  archivos+=("$dir/usuarios.sql")
fi

psql "$db" -v ON_ERROR_STOP=1 -q -f "$dir/esquema.sql" > /dev/null
{
  echo 'SET session_replication_role = replica;'
  cat "${archivos[@]}"
} | psql "$db" -v ON_ERROR_STOP=1 -q --single-transaction > /dev/null

esperado="$(conteos_respaldo "${archivos[@]}")"
if [ -z "$esperado" ]; then
  echo "::error::El respaldo no contiene datos de ninguna tabla."
  exit 1
fi
fallas=0
total=0
while read -r tabla filas; do
  real="$(psql "$db" -At -c "select count(*) from $tabla")"
  total=$((total + filas))
  if [ "$real" != "$filas" ]; then
    echo "::error::$tabla: respaldo $filas, restaurado $real"
    fallas=$((fallas + 1))
  fi
done <<< "$esperado"
tablas="$(printf '%s\n' "$esperado" | wc -l)"
if [ "$fallas" -gt 0 ]; then
  echo "::error::Restauración incompleta en $fallas de $tablas tablas."
  exit 1
fi
echo "Restauración verificada: $tablas tablas, $total filas, todas coinciden."
