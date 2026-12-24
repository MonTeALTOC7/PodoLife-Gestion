#!/usr/bin/env bash
# Limpieza selectiva de datos de PRUEBA. Por defecto SOLO SIMULA.
#
#   DATABASE_URL=… scripts/limpieza/limpiar.sh --seleccion seleccion.csv
#   DATABASE_URL=… scripts/limpieza/limpiar.sh --seleccion seleccion.csv --ejecutar --respaldo <id de la ejecución>
#
# Para ejecutar se exige una copia cifrada con restauración verificada de las últimas 6 horas (flujo
# «Respaldo de la base de datos») y escribir la confirmación. Ver docs/LIMPIEZA_SELECTIVA.md.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
seleccion='' ejecutar=0 respaldo=''
while [ $# -gt 0 ]; do
  case "$1" in
    --seleccion) seleccion="$2"; shift 2 ;;
    --ejecutar) ejecutar=1; shift ;;
    --respaldo) respaldo="$2"; shift 2 ;;
    *) echo "Argumento desconocido: $1" >&2; exit 2 ;;
  esac
done
: "${DATABASE_URL:?Defina DATABASE_URL}"
[ -f "$seleccion" ] || { echo "Indique --seleccion <archivo.csv> con las columnas tipo,numero." >&2; exit 2; }
case "$seleccion" in *"'"*) echo "El nombre del archivo no puede tener comillas." >&2; exit 2 ;; esac
filas=$(($(grep -c . "$seleccion") - 1))
[ "$filas" -gt 0 ] || { echo "La selección está vacía." >&2; exit 2; }

correr() {
  psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -v ejecutar_confirmado="$1" \
    -c "create temporary table seleccion (tipo text not null, numero text not null)" \
    -c "\\copy seleccion from '$seleccion' with (format csv, header true)" \
    -f "$here/limpieza.sql"
}

correr 0
[ "$ejecutar" = 1 ] || exit 0

case "$DATABASE_URL" in
  *@127.0.0.1[:/]*|*@localhost[:/]*|*host=/*) echo "(base local: no se exige respaldo)" ;;
  *)
    [ -n "$respaldo" ] || { echo "Falta --respaldo <id>: ejecute antes «Respaldo de la base de datos»." >&2; exit 1; }
    info=$(gh api "repos/MonTeALTOC7/PodoLife-Gestion/actions/runs/$respaldo" \
      --jq '[.path, .conclusion, .created_at] | @tsv')
    IFS=$'\t' read -r ruta conclusion creado <<<"$info"
    edad=$(($(date -u +%s) - $(date -u -d "$creado" +%s)))
    case "$ruta" in .github/workflows/respaldo.yml*|.github/workflows/supabase-nube.yml*) ;; *)
      echo "La ejecución $respaldo no es un respaldo." >&2; exit 1 ;; esac
    [ "$conclusion" = success ] || { echo "El respaldo no terminó bien ($conclusion)." >&2; exit 1; }
    [ "$edad" -le 21600 ] || { echo "El respaldo tiene más de 6 horas." >&2; exit 1; }
    ;;
esac

printf 'Para borrar definitivamente las %s filas seleccionadas escriba BORRAR %s: ' "$filas" "$filas"
read -r respuesta
[ "$respuesta" = "BORRAR $filas" ] || { echo "Cancelado: no se borró nada."; exit 1; }
correr 1
