import { CheckCircle2, ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { queryKeys, useCatalogAction, useItems, useReviewFlags, useServices, useStaff } from '@/data/queries'
import { formatDateTime } from '@/lib/format'
import type { ReviewEntity, ReviewFlag } from '@/types/domain'
import { FIELD_LABEL, formatObserved, REASON_LABEL } from '../catalogs/review-flags'

const GROUPS: { entity: ReviewEntity; title: string }[] = [
  { entity: 'item', title: 'Productos' },
  { entity: 'service', title: 'Servicios' },
  { entity: 'staff', title: 'Personal' },
  { entity: 'commission', title: 'Comisiones' },
  { entity: 'general', title: 'General' },
]

/**
 * Pendientes de la carga inicial: valores ausentes o contradictorios en la fuente. Se resuelven
 * al guardar el dato en su ficha, o se marcan como revisados cuando el valor actual es correcto.
 */
export function ReviewSection() {
  const query = useReviewFlags()
  const items = useItems()
  const services = useServices()
  const staff = useStaff()
  const resolve = useCatalogAction(
    (g, v: { id: string; resolution: 'confirmado' | 'descartado' }) => g.catalog.resolveReviewFlag(v.id, v.resolution),
    { success: 'Marcado como revisado', invalidate: [queryKeys.reviewFlags] },
  )

  function target(flag: ReviewFlag): { name: string; href: string | null } {
    const key = flag.entityKey
    if (flag.entity === 'item') {
      const row = items.data?.find((i) => i.sourceKey === key)
      return { name: row?.name ?? 'Producto', href: row ? `/inventario?editar=${row.id}` : null }
    }
    if (flag.entity === 'service') {
      const row = services.data?.find((s) => s.sourceKey === key)
      return { name: row?.name ?? 'Servicio', href: row ? `/servicios?editar=${row.id}` : null }
    }
    if (flag.entity === 'staff') {
      const row = staff.data?.find((s) => s.sourceKey === key)
      return { name: row?.fullName ?? 'Persona', href: row ? `/personal?editar=${row.id}` : null }
    }
    if (flag.entity === 'commission') return { name: 'Reglas de comisión', href: '/configuracion/comisiones' }
    return { name: 'Planilla', href: null }
  }

  return (
    <Card>
      <CardHeader
        icon={<ClipboardCheck className="size-4" />}
        title="Pendientes de la carga inicial"
        description="Datos que la fuente no trae o trae contradictorios. No se inventaron: complételos o confirme el valor actual."
      />
      <QueryState query={query}>
        {(flags) => {
          const open = flags.filter((f) => !f.resolvedAt)
          const done = flags.filter((f) => f.resolvedAt)
          if (flags.length === 0) {
            return (
              <EmptyState
                compact
                icon={<ClipboardCheck className="size-5" />}
                title="Sin pendientes"
                description="La carga inicial aún no se ha ejecutado o no dejó campos por completar."
              />
            )
          }
          return (
            <div className="flex flex-col">
              <p className="border-b border-line px-5 py-3 text-sm text-ink-700" data-testid="review-summary">
                <Badge tone={open.length ? 'warning' : 'success'}>{open.length}</Badge> pendiente(s) · {done.length}{' '}
                resuelto(s)
              </p>
              {open.length === 0 && (
                <EmptyState
                  compact
                  icon={<CheckCircle2 className="size-5" />}
                  title="Todo revisado"
                  description="No quedan campos pendientes de la carga inicial."
                />
              )}
              {GROUPS.map(({ entity, title }) => {
                const list = open.filter((f) => f.entity === entity)
                if (!list.length) return null
                return (
                  <section key={entity} aria-label={title} className="border-b border-line last:border-0">
                    <h3 className="bg-ink-50/70 px-5 py-2 text-xs font-semibold tracking-wide text-ink-500 uppercase">
                      {title} · {list.length}
                    </h3>
                    <ul className="divide-y divide-line">
                      {list.map((flag) => {
                        const t = target(flag)
                        return (
                          <FlagRow
                            key={flag.id}
                            flag={flag}
                            name={t.name}
                            action={
                              t.href ? (
                                <Link
                                  to={t.href}
                                  className="inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium text-teal-700 ring-1 ring-line hover:bg-teal-50"
                                >
                                  Completar
                                </Link>
                              ) : null
                            }
                            onReviewed={() => resolve.mutate({ id: flag.id, resolution: 'confirmado' })}
                            busy={resolve.isPending}
                          />
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
              {done.length > 0 && (
                <details className="px-5 py-3 text-sm">
                  <summary className="cursor-pointer font-medium text-ink-700">Ver resueltos ({done.length})</summary>
                  <ul className="mt-2 flex flex-col gap-1 text-ink-600">
                    {done.map((f) => (
                      <li key={f.id}>
                        {target(f).name} · {FIELD_LABEL[f.field] ?? f.field} —{' '}
                        {f.resolution === 'valor' ? 'valor registrado' : 'revisado'} {formatDateTime(f.resolvedAt)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )
        }}
      </QueryState>
    </Card>
  )
}

function FlagRow({
  flag,
  name,
  action,
  onReviewed,
  busy,
}: {
  flag: ReviewFlag
  name: string
  action: ReactNode
  onReviewed: () => void
  busy: boolean
}) {
  const observed = formatObserved(flag)
  return (
    <li
      className="flex flex-col gap-3 px-5 py-3 md:flex-row md:items-center md:justify-between"
      data-testid="review-flag"
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-ink-900">{name}</span>
          <span className="text-ink-500">·</span>
          <span className="text-ink-700">{FIELD_LABEL[flag.field] ?? flag.field}</span>
          <Badge tone={flag.reason === 'conflicto' ? 'danger' : 'warning'}>{REASON_LABEL[flag.reason]}</Badge>
        </p>
        <p className="mt-0.5 text-xs text-ink-500">{flag.message}</p>
        {observed && <p className="mt-0.5 text-xs text-ink-600">Valores en la fuente: {observed}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        {action}
        <Button size="sm" variant="secondary" onClick={onReviewed} disabled={busy}>
          Marcar revisado
        </Button>
      </div>
    </li>
  )
}
