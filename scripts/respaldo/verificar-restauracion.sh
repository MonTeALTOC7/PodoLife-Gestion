#!/usr/bin/env bash
# Restaura un respaldo (esquema.sql, datos.sql y, si hace falta, usuarios.sql) en una base Supabase
# local y vacía, y comprueba que cada tabla tenga exactamente las filas del respaldo (cantidad y
# contenido) y que las restricciones y disparadores queden idénticos a los del esquema respaldado.
# Uso: verificar-restauracion.sh <directorio-del-respaldo> <url-postgres-local>
# Solo imprime nombres de tablas, reglas y conteos: nunca contenido.
set -euo pipefail
# Mismo formato de texto que usa el volcado, para poder comparar el contenido.
export PGTZ=UTC PGDATESTYLE=ISO PGCLIENTENCODING=UTF8
dir="$1"
db="$2"
# «terse»: si una fila es rechazada, el error nombra la regla pero no imprime la fila (el registro es público).
sql() { psql "$db" -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse "$@"; }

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

sql -f "$dir/esquema.sql" > /dev/null

# Las reglas «NOT VALID» no se exigen a las filas anteriores a ellas, pero sí a las que se cargan: se
# retiran mientras entran los datos y se vuelven a crear igual (si no, un cierre de caja histórico
# impide restaurar).
reglas() {
  sql -At -c "select format(\$f\$$1\$f\$, conrelid::regclass, conname, pg_get_constraintdef(oid))
    from pg_constraint where contype = 'c' and not convalidated and connamespace = 'public'::regnamespace
   order by conname"
}
# Todas las restricciones (con su estado de validación) y los disparadores (con su activación).
protecciones() {
  sql -At -c "
    select 'restricción ' || conrelid::regclass || ' ' || conname || ' ' || convalidated || ' ' || pg_get_constraintdef(oid)
      from pg_constraint where conrelid <> 0 and connamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
    union all
    select 'disparador ' || tgrelid::regclass || ' ' || tgname || ' ' || tgenabled::text || ' ' || pg_get_triggerdef(oid)
      from pg_trigger where not tgisinternal
    order by 1"
}
antes="$(protecciones)"

quitar="$(reglas 'alter table %1$s drop constraint %2$I;')"
reponer="$(reglas 'alter table %1$s add constraint %2$I %3$s;')"

{
  echo 'SET session_replication_role = replica;'
  printf '%s\n' "$quitar"
  cat "${archivos[@]}"
  # El volcado puede vaciar search_path: las reglas repuestas nombran sus objetos completos.
  printf 'SET search_path = public;\n%s\n' "$reponer"
} | sql --single-transaction > /dev/null

despues="$(protecciones)"
if [ "$antes" != "$despues" ]; then
  echo "::error::Las restricciones o disparadores no quedaron como en el respaldo:"
  diff <(printf '%s\n' "$antes") <(printf '%s\n' "$despues") | grep '^[<>]' | cut -c1-200 || true
  exit 1
fi
n_reglas="$(printf '%s\n' "$antes" | grep -c '^restricción ')"
n_disparadores="$(printf '%s\n' "$antes" | grep -c '^disparador ' || true)"

esperado="$(conteos_respaldo "${archivos[@]}")"
if [ -z "$esperado" ]; then
  echo "::error::El respaldo no contiene datos de ninguna tabla."
  exit 1
fi
fallas=0
total=0
while read -r tabla filas; do
  real="$(sql -At -c "select count(*) from $tabla")"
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

# Contenido: huella de las filas del volcado frente a la de las restauradas, sin mostrar ninguna.
while IFS= read -r copia; do
  tabla="$(sed -E 's/^COPY ([^ ]+) .*/\1/' <<< "$copia")"
  columnas="$(sed -E 's/^COPY [^ ]+ \((.*)\) FROM stdin;$/\1/' <<< "$copia")"
  [ "$columnas" != "$copia" ] || continue # tabla sin columnas
  original="$(awk -v inicio="$copia" '
    $0 == inicio { dentro = 1; next }
    dentro && $0 == "\\." { exit }
    dentro { print }
  ' < <(cat "${archivos[@]}") | LC_ALL=C sort | sha256sum)"
  restaurado="$(sql -c "copy (select $columnas from $tabla) to stdout" | LC_ALL=C sort | sha256sum)"
  if [ "$original" != "$restaurado" ]; then
    echo "::error::$tabla: el contenido restaurado no es idéntico al del respaldo."
    fallas=$((fallas + 1))
  fi
done < <(cat "${archivos[@]}" | grep -E '^COPY [^ ]+ .*FROM stdin;$')
if [ "$fallas" -gt 0 ]; then exit 1; fi

echo "Restauración verificada: $tablas tablas, $total filas, todas coinciden (cantidad y contenido); $n_reglas restricciones y $n_disparadores disparadores idénticos."
