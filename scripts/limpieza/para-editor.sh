#!/usr/bin/env bash
# Genera la limpieza selectiva para pegarla en Supabase → SQL Editor, sin contraseña de la base.
#   scripts/limpieza/para-editor.sh seleccion.csv               > simulacion.sql   (nunca borra)
#   scripts/limpieza/para-editor.sh seleccion.csv --ejecutar    > ejecucion.sql    (BORRA al ejecutarse)
# La simulación hace todo el proceso y termina a propósito con un error que muestra el resultado: así la
# base lo deshace por completo. No guardar la selección ni el resultado en el repositorio.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
csv="${1:?Indique seleccion.csv}"
modo="${2:-}"
[ -z "$modo" ] || [ "$modo" = --ejecutar ] || { echo "Opción desconocida: $modo" >&2; exit 2; }
filas=$(tail -n +2 "$csv" | tr -d '\r' | grep . || true)
[ -n "$filas" ] || { echo "La selección está vacía." >&2; exit 2; }
if grep -qvE '^(caja|venta|gasto|obligacion|compra|adelanto|planilla|inventario|cita|paciente|asistencia),[A-Za-z0-9._-]+$' <<<"$filas"; then
  echo "Hay filas que no tienen la forma tipo,numero." >&2
  exit 2
fi
echo 'begin;'
echo 'create temporary table seleccion (tipo text not null, numero text not null) on commit drop;'
sed -E "s/^([^,]+),(.+)$/insert into seleccion values ('\1', '\2');/" <<<"$filas"
# Cuerpo común, sin las órdenes propias de psql ni su control de transacción.
sed -E '/^\\/d; /^begin;$/d; /^  (commit|rollback);$/d; /^  \\/d' "$here/limpieza.sql"
if [ "$modo" = --ejecutar ]; then
  echo "create temporary table resultado as select tabla, count(distinct id) as borrados from elegidos group by 1;"
  echo 'commit;'
  echo 'select * from resultado order by 1;'
else
  cat <<'SQL'
do $$
begin
  raise exception 'SIMULACIÓN CORRECTA, no se borró nada. Se borrarían: %', (select string_agg(tabla || ' ' || n, ', ')
    from (select tabla, count(distinct id) as n from elegidos group by 1 order by 1) x);
end $$;
rollback;
SQL
fi
