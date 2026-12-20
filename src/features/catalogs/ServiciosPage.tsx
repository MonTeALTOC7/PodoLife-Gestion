import { Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { useServices } from '@/data/queries'
import { formatCurrency, normalizeSearch } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { ServiceRow } from '@/types/domain'
import { PhaseBadge } from '../PhaseBadge'
import { ActiveBadge, PendingBadge } from './StatusBadge'
import { CatalogToolbar, StatTile } from './CatalogToolbar'
import { matchesStatus, type StatusFilter } from './status'

const columns: Column<ServiceRow>[] = [
  {
    key: 'name',
    header: 'Servicio',
    primary: true,
    cell: (r) => (
      <span className="flex flex-col">
        <span className="font-medium text-ink-900">{r.name}</span>
        {r.fromInitialLoad && <span className="text-xs text-ink-500">Carga inicial</span>}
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
    cell: (r) => (r.durationMinutes ? `${r.durationMinutes} min` : <PendingBadge />),
  },
  {
    key: 'price',
    header: 'Tarifa vigente',
    className: 'text-right tabular-nums',
    cell: (r) => (r.currentPrice ? formatCurrency(r.currentPrice) : <PendingBadge>Por confirmar</PendingBadge>),
  },
  { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
]

export function ServiciosPage() {
  const module = getModule('servicios')
  const query = useServices()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('activos')
  const [category, setCategory] = useState('')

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
      <PageHeader eyebrow={<PhaseBadge module={module} />} title={module.label} description={module.summary} />
      <Alert tone="info" title="Consulta del catálogo">
        El catálogo proviene de la carga inicial autorizada. La edición de servicios, duraciones y tarifas versionadas
        se habilita en la fase 2. Los importes observados en la fuente no se asumen como tarifas definitivas.
      </Alert>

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
                description="Los servicios, categorías y tarifas se crearán con la carga inicial desde la fuente aprobada. Consulte el estado en Configuración."
                actions={
                  <Link
                    to="/configuracion/carga-inicial"
                    className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline"
                  >
                    Ver estado de la carga inicial
                  </Link>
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
                  <DataTable rows={rows} columns={columns} getRowKey={(r) => r.id} caption="Catálogo de servicios" />
                )}
                <p className="border-t border-line px-5 py-3 text-xs text-ink-500">
                  <Badge tone="neutral">{rows.length}</Badge> de {data.length} servicios
                </p>
              </>
            )
          }
        </QueryState>
      </Card>
    </div>
  )
}
