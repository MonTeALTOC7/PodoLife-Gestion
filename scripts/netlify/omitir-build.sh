#!/usr/bin/env bash
# Decide si Netlify debe construir y publicar (ver netlify.toml, [build] ignore).
# Cada publicación de producción consume 15 de los 300 créditos mensuales del plan gratuito:
# se omite el build cuando el cambio no altera el sitio (documentación, pruebas, base de datos,
# respaldos, scripts de operación o flujos de GitHub).
# Códigos de salida de Netlify: 0 = omitir el build; 1 = construir.
# Ante cualquier duda (sin build anterior, historial incompleto) se construye.
set -u

base="${CACHED_COMMIT_REF:-}"
head="${COMMIT_REF:-HEAD}"

if [ -z "$base" ] || [ "$base" = "$head" ]; then
  echo "Sin build anterior con el que comparar: se construye."
  exit 1
fi

if ! files="$(git diff --name-only "$base" "$head" 2>/dev/null)"; then
  echo "No se pudo comparar con el build anterior: se construye."
  exit 1
fi

if [ -z "$files" ]; then
  echo "Sin cambios desde el build anterior: se omite."
  exit 0
fi

while IFS= read -r file; do
  case "$file" in
    docs/* | tests/* | supabase/* | .github/* | scripts/* | netlify/tests/* | *.md | *.test.ts | *.test.tsx | \
      .gitignore | .prettierignore | .editorconfig | LICENSE) ;;
    *)
      echo "Cambio que afecta al sitio: $file. Se construye."
      exit 1
      ;;
  esac
done <<< "$files"

echo "Solo cambiaron documentación, pruebas, base de datos, respaldos o flujos: se omite el build."
exit 0
