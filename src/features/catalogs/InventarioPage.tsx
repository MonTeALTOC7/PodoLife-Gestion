import { Boxes, Pencil, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useItems } from '@/data/queries'
import { formatCurrency, normalizeSearch } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { ItemKind, ItemRow } from '@/types/domain'
import { IntentNotice } from '../IntentNotice'
import { PhaseBadge } from '../PhaseBadge'
import { ActiveBadge } from './StatusBadge'
import { ItemEditor } from './editors'
import { FlagBadge } from './review'
import { useOpenFlags } from './review-flags'
import { useEditTarget } from './useEditTarget'
import { CatalogToolbar, StatTile } from './CatalogToolbar'
import { matchesStatus, type StatusFilter } from './status'

const KIND_OPTIONS = [
  { value: 'producto', label: 'Productos' },
  { value: 'suministro', label: 'Suministros' },
] as const

function columnsFor(kind: ItemKind, flags: ReturnType<typeof useOpenFlags>): Column<ItemRow>[] {
  const base: Column<ItemRow>[] = [
    {
      key: 'name',
      header: kind === 'producto' ? 'Producto' : 'Suministro',
      primary: true,
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-medium text-ink-900">{r.name}</span>
          <span className="text-xs text-ink-500">{r.sku ?? 'Sin SKU'}</span>
        </span>
      ),
    },
    { key: 'unit', header: 'Unidad', cell: (r) => r.unitName },
    {
      key: 'min',
      header: 'Mínimo',
      className: 'tabular-nums',
      cell: (r) => r.minStock ?? <span className="text-ink-500">—</span>,
    },
    {
      key: 'stock',
      header: 'Existencia',
      cell: () => (
        <span className="text-ink-500" title="La existencia inicial se registra por conteo físico en la fase 3">
          Sin conteo
        </span>
      ),
    },
  ]
  if (kind === 'producto') {
    base.push({
      key: 'price',
      header: 'Precio vigente',
      className: 'text-right tabular-nums',
      cell: (r) =>
        r.currentPrice ? (
          formatCurrency(r.currentPrice)
        ) : (
          <FlagBadge flag={flags.find(r.sourceKey, 'sale_price')} fallback="Por confirmar" />
        ),
    })
  }
  base.push({ key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> })
  return base
}

export function InventarioPage() {
  const module = getModule('inventario')
  const query = useItems()
  const [kind, setKind] = useState<ItemKind>('producto')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('activos')
  const flags = useOpenFlags()
  const editor = useEditTarget(query.data)

  const rows = useMemo(() => {
    const q = normalizeSearch(search)
    return (query.data ?? []).filter(
      (i) =>
        i.kind === kind &&
        matchesStatus(i.isActive, status) &&
        (!q || normalizeSearch(`${i.name} ${i.sku ?? ''}`).includes(q)),
    )
  }, [query.data, kind, search, status])

  const products = query.data?.filter((i) => i.kind === 'producto' && i.isActive) ?? []
  const supplies = query.data?.filter((i) => i.kind === 'suministro' && i.isActive) ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description={module.summary}
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
            {kind === 'producto' ? 'Agregar producto' : 'Agregar suministro'}
          </Button>
        }
      />
      <IntentNotice module={module} />
      <Alert tone="info" title="Artículos sin movimientos">
        Se diferencia el producto comercial (se vende) del suministro clínico (se consume en la atención). Las
        existencias se calcularán como entradas menos salidas a partir del conteo inicial documentado (fase 3); no se
        cargan saldos históricos.
      </Alert>

      {query.data && query.data.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Productos activos" value={products.length} />
          <StatTile label="Suministros activos" value={supplies.length} />
          <StatTile label="Productos sin precio" value={products.filter((p) => p.currentPrice === null).length} />
          <StatTile
            label="Sin mínimo definido"
            value={[...products, ...supplies].filter((i) => i.minStock === null).length}
          />
        </div>
      )}

      <Card>
        <QueryState query={query}>
          {(data) =>
            data.length === 0 ? (
              <EmptyState
                icon={<Boxes className="size-6" />}
                title="Aún no hay artículos registrados"
                description="Los productos comerciales y suministros clínicos se crearán con la carga inicial desde la fuente aprobada."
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
                <div className="border-b border-line px-5 pt-4">
                  <SegmentedControl
                    label="Tipo de artículo"
                    value={kind}
                    onChange={setKind}
                    options={KIND_OPTIONS}
                    className="mb-0"
                  />
                </div>
                <CatalogToolbar
                  search={search}
                  onSearch={setSearch}
                  searchLabel="Buscar artículo"
                  status={status}
                  onStatus={setStatus}
                />
                {rows.length === 0 ? (
                  <EmptyState
                    compact
                    title="Sin coincidencias"
                    description="Ajuste la búsqueda, el tipo o los filtros."
                  />
                ) : (
                  <DataTable
                    rows={rows}
                    columns={columnsFor(kind, flags)}
                    getRowKey={(r) => r.id}
                    actions={(r) => (
                      <IconButton label={`Editar ${r.name}`} size="sm" onClick={() => editor.open(r)}>
                        <Pencil className="size-4" />
                      </IconButton>
                    )}
                    caption={kind === 'producto' ? 'Productos comerciales' : 'Suministros clínicos'}
                  />
                )}
                <p className="border-t border-line px-5 py-3 text-xs text-ink-500">
                  <Badge tone="neutral">{rows.length}</Badge> artículos en la vista
                </p>
              </>
            )
          }
        </QueryState>
      </Card>
      <ItemEditor target={editor.target} kind={kind} onClose={editor.close} />
    </div>
  )
}
