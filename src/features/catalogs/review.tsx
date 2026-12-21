import { AlertTriangle } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/lib/format'
import type { ReviewFlag } from '@/types/domain'
import { formatObserved, isMoneyField, REASON_LABEL } from './review-flags'

/** Insignia en tablas: el valor falta o es contradictorio en la fuente. */
export function FlagBadge({ flag, fallback = 'Pendiente' }: { flag?: ReviewFlag; fallback?: string }) {
  if (!flag) return <Badge tone="warning">{fallback}</Badge>
  const observed = formatObserved(flag)
  const text = flag.reason === 'conflicto' && observed ? `Conflicto: ${observed}` : REASON_LABEL[flag.reason]
  return (
    <span title={flag.message} className="inline-flex max-w-full">
      <Badge tone={flag.reason === 'conflicto' ? 'danger' : 'warning'} wrap>
        {text}
      </Badge>
    </span>
  )
}

/**
 * Aviso dentro del formulario de edición: explica por qué el campo está pendiente y, si la fuente
 * trae valores, permite usar uno de ellos con un clic (decisión del administrador, no del sistema).
 */
export function FlagHint({ flag, onPick }: { flag?: ReviewFlag; onPick?: (value: number) => void }) {
  if (!flag) return null
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2.5 text-xs text-amber-800"
      data-testid={`flag-${flag.field}`}
    >
      <p className="flex items-start gap-2">
        <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>
          <strong className="font-semibold">{REASON_LABEL[flag.reason]}.</strong> {flag.message}
        </span>
      </p>
      {onPick && flag.observed.length > 0 && flag.observed.length <= 6 && (
        <div className="flex flex-wrap gap-1.5 pl-5">
          {flag.observed.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onPick(v)}
              className="rounded-md border border-amber-800/25 bg-white px-2 py-1 font-medium text-amber-800 hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:outline-none"
            >
              Usar {isMoneyField(flag.field) ? formatCurrency(v) : v}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
