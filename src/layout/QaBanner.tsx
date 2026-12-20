import { FlaskConical } from 'lucide-react'
import { IS_QA_MODE } from '@/config/env'

/** Franja visible en modo QA: deja claro que los datos son ficticios. */
export function QaBanner() {
  if (!IS_QA_MODE) return null
  return (
    <div
      data-testid="qa-banner"
      className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-800"
    >
      <FlaskConical aria-hidden className="size-3.5" />
      Modo QA: datos ficticios en memoria. No se conecta a Supabase.
    </div>
  )
}
