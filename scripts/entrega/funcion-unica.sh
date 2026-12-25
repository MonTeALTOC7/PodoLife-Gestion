#!/usr/bin/env bash
# Une supabase/functions/admin-usuarios en un solo archivo, para pegarlo en Supabase → Edge Functions →
# Deploy a new function → Via Editor (sin token). La función no contiene claves: las provee Supabase.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../supabase/functions/admin-usuarios"
sed -E 's/^export //' handler.ts
sed -E "/^import .*handler/d" index.ts
