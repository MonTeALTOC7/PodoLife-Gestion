import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { IconButton } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { queryKeys, useCatalogAction, useVersions } from '@/data/queries'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import type { VersionedTarget } from '@/types/domain'

const INVALIDATE = {
  item: [queryKeys.items],
  service: [queryKeys.services],
  salary: [queryKeys.staff, ['catalog', 'compensation']],
} as const

/**
 * Historial de vigencias de un precio, tarifa o salario. La versión vigente y las cerradas
 * son de solo lectura (la base de datos lo garantiza); las programadas se pueden eliminar.
 */
export function VersionHistory({ target, id, label }: { target: VersionedTarget; id: string; label: string }) {
  const versions = useVersions(target, id)
  const today = clinicDateKey()
  const remove = useCatalogAction((g, validFrom: string) => g.catalog.removeVersion(target, id, validFrom), {
    success: 'Vigencia programada eliminada',
    error: 'No se eliminó la vigencia',
    invalidate: [queryKeys.versions(target, id), ...INVALIDATE[target]],
  })
  if (versions.isPending) return <Spinner label="Cargando historial" />
  const rows = versions.data ?? []
  if (rows.length === 0) return <p className="text-xs text-ink-500">Sin historial de {label.toLowerCase()}.</p>
  const current = rows.find((v) => v.validFrom <= today)
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold tracking-wide text-ink-500 uppercase">
        Historial de {label.toLowerCase()}
      </p>
      <ul
        className="divide-y divide-line rounded-lg border border-line"
        aria-label={`Historial de ${label.toLowerCase()}`}
      >
        {rows.map((v) => {
          const state = v.validFrom > today ? 'programada' : v === current ? 'vigente' : 'cerrada'
          return (
            <li key={v.validFrom} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-28 shrink-0 text-ink-600 tabular-nums">
                {formatDateKey(v.validFrom, { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
              <span className="flex-1 font-medium text-ink-900 tabular-nums">
                {v.value === null ? <span className="text-ink-500">Pendiente</span> : formatCurrency(v.value)}
              </span>
              <Badge tone={state === 'vigente' ? 'success' : state === 'programada' ? 'teal' : 'neutral'}>
                {state === 'vigente' ? 'Vigente' : state === 'programada' ? 'Programada' : 'Histórica'}
              </Badge>
              {v.validFrom >= today ? (
                <IconButton
                  label={`Eliminar vigencia del ${formatDateKey(v.validFrom, { day: 'numeric', month: 'long' })}`}
                  size="sm"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(v.validFrom)}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              ) : (
                <span className="size-8" aria-hidden />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
