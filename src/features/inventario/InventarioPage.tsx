import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Boxes,
  ClipboardCheck,
  History,
  Pencil,
  Plus,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { SearchInput } from '@/components/ui/SearchInput'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useItems, useStock, useWarehouses } from '@/data/queries'
import { formatCurrency, normalizeSearch } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { ItemKind } from '@/types/domain'
import { ItemEditor } from '../catalogs/editors'
import { FlagBadge } from '../catalogs/review'
import { useOpenFlags } from '../catalogs/review-flags'
import { StatTile } from '../catalogs/CatalogToolbar'
import { useEditTarget } from '../catalogs/useEditTarget'
import { PhaseBadge } from '../PhaseBadge'
import { KardexDialog } from './KardexDialog'
import { MovementDialog, type MovementRequest } from './MovementDialog'
import { STATE_LABEL, summarizeStock, type ItemStock, type StockState } from './stock'

const KIND_OPTIONS = [
  { value: 'producto', label: 'Productos' },
  { value: 'suministro', label: 'Insumos' },
] as const

const STATE_TONE: Record<StockState, BadgeTone> = {
  disponible: 'success',
  bajo_minimo: 'warning',
  agotado: 'danger',
  sin_conteo: 'neutral',
}

const qty = (n: number) => n.toLocaleString('es-NI', { maximumFractionDigits: 3 })

export function InventarioPage() {
  const module = getModule('inventario')
  const [params, setParams] = useSearchParams()
  const stockQuery = useStock()
  const items = useItems()
  const warehousesQuery = useWarehouses()
  const editor = useEditTarget(items.data)
  const flags = useOpenFlags()
  const sourceKeys = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i.sourceKey])), [items.data])
  const [kind, setKind] = useState<ItemKind>('producto')
  const [search, setSearch] = useState('')
  const [warehouseId, setWarehouseId] = useState<string>('')
  const [onlyAlerts, setOnlyAlerts] = useState(false)
  const [movementState, setMovement] = useState<MovementRequest | null>(null)
  // Acceso rápido «Entrada de inventario» desde el menú (?nuevo=entrada).
  const movement: MovementRequest | null =
    movementState ?? (params.get('nuevo') === 'entrada' ? { mode: 'entrada', kind } : null)
  const closeMovement = () => {
    setMovement(null)
    if (params.has('nuevo')) setParams({}, { replace: true })
  }
  const [kardexItem, setKardexItem] = useState<ItemStock | null>(null)

  const warehouses = useMemo(
    () => (warehousesQuery.data ?? []).filter((w) => w.isActive).sort((a, b) => a.name.localeCompare(b.name)),
    [warehousesQuery.data],
  )
  const all = useMemo(() => summarizeStock(stockQuery.data ?? [], warehouseId || null), [stockQuery.data, warehouseId])

  const ofKind = all.filter((s) => s.kind === kind)
  const rows = useMemo(() => {
    const q = normalizeSearch(search)
    return ofKind.filter(
      (s) =>
        (!q || normalizeSearch(`${s.name} ${s.sku ?? ''}`).includes(q)) &&
        (!onlyAlerts || s.state === 'agotado' || s.state === 'bajo_minimo'),
    )
  }, [ofKind, search, onlyAlerts])

  const valued = ofKind.filter((s) => s.costStatus === 'valorado')
  const pendingCost = ofKind.filter((s) => s.costStatus === 'pendiente')
  const totalValue = valued.reduce((a, s) => a + (s.value ?? 0), 0)
  const alerts = ofKind.filter((s) => s.state === 'agotado' || s.state === 'bajo_minimo')
  const uncounted = ofKind.filter((s) => s.state === 'sin_conteo')

  const columns: Column<ItemStock>[] = [
    {
      key: 'name',
      header: kind === 'producto' ? 'Producto' : 'Insumo',
      primary: true,
      cell: (r) => (
        <button type="button" className="flex flex-col text-left" onClick={() => setKardexItem(r)}>
          <span className="font-medium text-ink-900 hover:underline">{r.name}</span>
          <span className="text-xs text-ink-500">{r.sku ?? r.unitName}</span>
        </button>
      ),
    },
    {
      key: 'qty',
      header: 'Existencia',
      className: 'text-right tabular-nums',
      cell: (r) =>
        r.counted ? (
          <span className="font-semibold text-ink-900">
            {qty(r.quantity)} <span className="text-xs font-normal text-ink-500">{r.unitName}</span>
          </span>
        ) : (
          <span className="text-ink-500">—</span>
        ),
    },
    {
      key: 'min',
      header: 'Mínimo',
      className: 'hidden text-right tabular-nums lg:table-cell',
      cell: (r) => (r.minStock === null ? <span className="text-ink-500">—</span> : qty(r.minStock)),
    },
    {
      key: 'cost',
      header: 'Costo prom.',
      className: 'text-right tabular-nums',
      cell: (r) =>
        r.costStatus === 'pendiente' ? (
          <span className="text-xs text-amber-800">Pendiente</span>
        ) : (
          formatCurrency(r.avgCost)
        ),
    },
    ...(kind === 'producto'
      ? [
          {
            key: 'price',
            header: 'Precio',
            className: 'text-right tabular-nums',
            cell: (r: ItemStock) =>
              r.salePrice === null ? (
                <FlagBadge flag={flags.find(sourceKeys.get(r.itemId) ?? null, 'sale_price')} fallback="Sin precio" />
              ) : (
                formatCurrency(r.salePrice)
              ),
          },
        ]
      : []),
    {
      key: 'value',
      header: 'Valor al costo',
      className: 'hidden text-right tabular-nums xl:table-cell',
      hideOnCard: true,
      cell: (r) =>
        r.costStatus === 'pendiente' ? (
          <span className="text-xs text-amber-800">Pendiente</span>
        ) : (
          formatCurrency(r.value)
        ),
    },
    {
      key: 'state',
      header: 'Estado',
      cell: (r) => (
        <Badge tone={STATE_TONE[r.state]} dot>
          {STATE_LABEL[r.state]}
        </Badge>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description="Existencias, entradas, salidas y ajustes de productos e insumos."
        actions={
          <>
            <Button
              variant="accent"
              icon={<ArrowDownToLine className="size-4" />}
              onClick={() => setMovement({ mode: 'entrada', kind })}
            >
              Entrada
            </Button>
            <Button
              variant="secondary"
              icon={<ArrowUpFromLine className="size-4" />}
              onClick={() => setMovement({ mode: 'salida', kind })}
            >
              Salida
            </Button>
            <Button
              variant="secondary"
              icon={<ClipboardCheck className="size-4" />}
              onClick={() => setMovement({ mode: 'ajuste', kind })}
            >
              Ajuste
            </Button>
            {warehouses.length > 1 && (
              <Button
                variant="secondary"
                icon={<ArrowLeftRight className="size-4" />}
                onClick={() => setMovement({ mode: 'transferir', kind })}
              >
                Transferir
              </Button>
            )}
          </>
        }
      />

      {stockQuery.data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={kind === 'producto' ? 'Productos' : 'Insumos'} value={ofKind.length} />
          <StatTile
            label="Valor al costo"
            value={formatCurrency(totalValue)}
            hint={
              pendingCost.length > 0
                ? `${pendingCost.length} con costo pendiente (no incluidos)`
                : 'Costo promedio de compra'
            }
          />
          <button
            type="button"
            className="text-left"
            onClick={() => setOnlyAlerts((v) => !v)}
            aria-pressed={onlyAlerts}
          >
            <StatTile
              label="Por reponer o agotados"
              value={alerts.length}
              hint={onlyAlerts ? 'Mostrando solo estos · tocar para ver todos' : 'Tocar para ver solo estos'}
            />
          </button>
          <StatTile label="Sin conteo inicial" value={uncounted.length} hint="Registre su existencia con «Entrada»" />
        </div>
      )}

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center xl:justify-between">
          <SegmentedControl label="Tipo de artículo" value={kind} onChange={setKind} options={KIND_OPTIONS} />
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {warehouses.length > 1 && (
              <select
                aria-label="Almacén"
                className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm focus:border-teal-500 focus:ring-3 focus:ring-teal-500/20 focus:outline-none"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
              >
                <option value="">Todos los almacenes</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            )}
            <SearchInput className="sm:w-64" label="Buscar artículo" value={search} onChange={setSearch} />
            <Button variant="ghost" icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
              Nuevo
            </Button>
          </div>
        </div>
        <QueryState query={stockQuery}>
          {() =>
            ofKind.length === 0 ? (
              <EmptyState
                icon={<Boxes className="size-6" />}
                title="Aún no hay artículos"
                description="Los productos e insumos se crean con la carga inicial o con el botón «Nuevo»."
                actions={
                  <Link
                    to="/configuracion/carga-inicial"
                    className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline"
                  >
                    Ver estado de la carga inicial
                  </Link>
                }
              />
            ) : rows.length === 0 ? (
              <EmptyState compact title="Sin coincidencias" description="Ajuste la búsqueda o los filtros." />
            ) : (
              <DataTable
                rows={rows}
                columns={columns}
                getRowKey={(r) => r.itemId}
                caption={kind === 'producto' ? 'Existencias de productos' : 'Existencias de insumos'}
                actions={(r) => (
                  <>
                    <IconButton label={`Kárdex de ${r.name}`} size="sm" onClick={() => setKardexItem(r)}>
                      <History className="size-4" />
                    </IconButton>
                    <IconButton
                      label={`Entrada de ${r.name}`}
                      size="sm"
                      onClick={() => setMovement({ mode: 'entrada', itemId: r.itemId })}
                    >
                      <ArrowDownToLine className="size-4" />
                    </IconButton>
                    <IconButton
                      label={`Editar ${r.name}`}
                      size="sm"
                      onClick={() => {
                        const item = items.data?.find((i) => i.id === r.itemId)
                        if (item) editor.open(item)
                      }}
                    >
                      <Pencil className="size-4" />
                    </IconButton>
                  </>
                )}
              />
            )
          }
        </QueryState>
      </Card>

      <MovementDialog
        request={warehouses.length > 0 && stockQuery.data ? movement : null}
        onClose={closeMovement}
        warehouses={warehouses}
        stock={all}
      />
      <KardexDialog item={kardexItem} onClose={() => setKardexItem(null)} />
      <ItemEditor
        target={editor.target}
        kind={kind}
        onClose={() => {
          editor.close()
          void stockQuery.refetch()
        }}
      />
    </div>
  )
}
