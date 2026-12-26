import { useAuth } from '@/auth/AuthContext'
import { Pencil, Plus, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { useServices } from '@/data/queries'
import { formatCurrency, normalizeSearch } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { ServiceRow } from '@/types/domain'
import { ActiveBadge } from './StatusBadge'
import { ServiceEditor } from './editors'
import { FlagBadge } from './review'
import { useOpenFlags } from './review-flags'
import { useEditTarget } from './useEditTarget'
import { CatalogToolbar, StatTile } from './CatalogToolbar'
import { matchesStatus, type StatusFilter } from './status'

const columnsFor = (flags: ReturnType<typeof useOpenFlags>): Column<ServiceRow>[] => [
  {
    key: 'name',
    header: 'Servicio',
    primary: true,
    cell: (r) => (
      <span className="flex flex-col">
        <span className="font-medium text-ink-900">{r.name}</span>
      </span>
    ),
  },
  {
    key: 'category',
    header: 'Categoría',
    cell: (r) => r.categoryName ?? <span className="text-ink-500">Sin categoría</span>,
  },
  {
    key: 'duration',
    header: 'Duración',
    cell: (r) =>
      r.durationMinutes ? `${r.durationMinutes} min` : <FlagBadge flag={flags.find(r.sourceKey, 'duration_minutes')} />,
  },
  {
    key: 'price',
    header: 'Tarifa vigente',
    className: 'text-right tabular-nums',
    cell: (r) =>
      r.currentPrice ? (
        formatCurrency(r.currentPrice)
      ) : (
        <FlagBadge flag={flags.find(r.sourceKey, 'price')} fallback="Por confirmar" />
      ),
  },
  { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
]

export function ServiciosPage() {
  const module = getModule('servicios')
  const query = useServices()
  const canEdit = useAuth().can('catalog.write')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('activos')
  const [category, setCategory] = useState('')
  const flags = useOpenFlags()
  const editor = useEditTarget(query.data)

  const categories = useMemo(
    () => [...new Set((query.data ?? []).map((s) => s.categoryName).filter((c): c is string => Boolean(c)))].sort(),
    [query.data],
  )

  const rows = useMemo(() => {
    const q = normalizeSearch(search)
    return (query.data ?? []).filter(
      (s) =>
        matchesStatus(s.isActive, status) &&
        (!category || s.categoryName === category) &&
        (!q || normalizeSearch(`${s.name} ${s.categoryName ?? ''}`).includes(q)),
    )
  }, [query.data, search, status, category])

  const active = query.data?.filter((s) => s.isActive) ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={module.label}
        actions={
          canEdit && (
            <Button icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
              Agregar servicio
            </Button>
          )
        }
      />
      {canEdit && (
        <Alert tone="info" title="Tarifas y duraciones">
          Defina aquí la tarifa y la duración de cada servicio. Cada cambio de tarifa queda registrado con la fecha
          desde la que rige y se conserva el historial.
        </Alert>
      )}

      {query.data && query.data.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Servicios activos" value={active.length} />
          <StatTile label="Categorías" value={categories.length} />
          <StatTile label="Sin duración" value={active.filter((s) => s.durationMinutes === null).length} />
          <StatTile label="Sin tarifa vigente" value={active.filter((s) => s.currentPrice === null).length} />
        </div>
      )}

      <Card>
        <QueryState query={query}>
          {(data) =>
            data.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="size-6" />}
                title="Aún no hay servicios en el catálogo"
                description="Agregue los servicios que ofrece la clínica con su tarifa y duración para poder agendar y cobrar."
                actions={
                  canEdit && (
                    <Button icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
                      Agregar servicio
                    </Button>
                  )
                }
              />
            ) : (
              <>
                <CatalogToolbar
                  search={search}
                  onSearch={setSearch}
                  searchLabel="Buscar servicio"
                  status={status}
                  onStatus={setStatus}
                  extra={
                    categories.length > 0 && (
                      <select
                        aria-label="Filtrar por categoría"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm"
                      >
                        <option value="">Todas las categorías</option>
                        {categories.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    )
                  }
                />
                {rows.length === 0 ? (
                  <EmptyState compact title="Sin coincidencias" description="Ajuste la búsqueda o los filtros." />
                ) : (
                  <DataTable
                    rows={rows}
                    columns={columnsFor(flags)}
                    getRowKey={(r) => r.id}
                    caption="Catálogo de servicios"
                    actions={
                      canEdit
                        ? (r) => (
                            <IconButton label={`Editar ${r.name}`} size="sm" onClick={() => editor.open(r)}>
                              <Pencil className="size-4" />
                            </IconButton>
                          )
                        : undefined
                    }
                  />
                )}
                <p className="border-t border-line px-5 py-3 text-xs text-ink-500">
                  <Badge tone="neutral">{rows.length}</Badge> de {data.length} servicios
                </p>
              </>
            )
          }
        </QueryState>
      </Card>
      <ServiceEditor target={canEdit ? editor.target : null} onClose={editor.close} />
    </div>
  )
}
