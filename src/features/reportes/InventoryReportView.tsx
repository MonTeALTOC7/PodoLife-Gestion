import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { QueryState } from '@/components/ui/QueryState'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { StatTile } from '@/features/catalogs/CatalogToolbar'
import { movementLabel } from '@/features/inventario/labels'
import { STATE_LABEL, summarizeStock, type ItemStock } from '@/features/inventario/stock'
import { useMovements, useRotation, useStock } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { formatCurrency, formatDateTime } from '@/lib/format'
import type { MovementRow, RotationRow } from '@/types/domain'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'
import { useSite } from '@/features/site'

type Sub = 'existencias' | 'movimientos' | 'rotacion'

const SUBS = [
  { value: 'existencias', label: 'Existencias' },
  { value: 'movimientos', label: 'Movimientos' },
  { value: 'rotacion', label: 'Rotación' },
] as const

const stockCols: ReportColumn<ItemStock>[] = [
  { header: 'Artículo', value: (r) => r.name, width: 32 },
  { header: 'Tipo', value: (r) => (r.kind === 'producto' ? 'Producto' : 'Insumo') },
  { header: 'Existencia', value: (r) => (r.counted ? r.quantity : null), type: 'number' },
  { header: 'Mínimo', value: (r) => r.minStock, type: 'number' },
  { header: 'Costo prom.', value: (r) => r.avgCost, type: 'money' },
  {
    header: 'Valor al costo',
    value: (r) => (r.costStatus === 'pendiente' ? null : r.value),
    type: 'money',
    render: (r) =>
      r.costStatus === 'pendiente' ? (
        <span className="text-xs text-amber-800">Pendiente</span>
      ) : (
        formatCurrency(r.value)
      ),
  },
  {
    header: 'Estado',
    value: (r) => STATE_LABEL[r.state],
    render: (r) => (
      <Badge
        tone={
          r.state === 'agotado'
            ? 'danger'
            : r.state === 'bajo_minimo'
              ? 'warning'
              : r.state === 'disponible'
                ? 'success'
                : 'neutral'
        }
      >
        {STATE_LABEL[r.state]}
      </Badge>
    ),
  },
]

const movementCols: ReportColumn<MovementRow>[] = [
  {
    header: 'Fecha',
    value: (r) => formatDateTime(r.createdAt),
    // Día y hora en dos líneas fijas: la columna no se estira ni se parte en cinco.
    render: (r) => {
      const [day, ...time] = formatDateTime(r.createdAt).split(', ')
      return (
        <>
          <span className="block">{day}</span>
          <span className="block text-ink-500">{time.join(', ')}</span>
        </>
      )
    },
    width: 18,
    nowrap: true,
  },
  {
    header: 'Documento',
    value: (r) => (r.saleNumber ? `${r.documentNumber} · ${r.saleNumber}` : r.documentNumber),
    render: (r) => (
      <>
        <span className="block">{r.documentNumber}</span>
        {r.saleNumber && <span className="block text-ink-500">{r.saleNumber}</span>}
      </>
    ),
    width: 18,
    nowrap: true,
  },
  { header: 'Movimiento', value: (r) => movementLabel(r.kind, r.subtype), width: 20 },
  { header: 'Artículo', value: (r) => r.itemName, width: 28 },
  { header: 'Almacén', value: (r) => r.warehouseName, width: 18 },
  { header: 'Entra', value: (r) => r.quantityIn, type: 'number' },
  { header: 'Sale', value: (r) => r.quantityOut, type: 'number' },
  { header: 'Saldo', value: (r) => r.balanceAfter, type: 'number' },
  { header: 'Motivo / ref.', value: (r) => [r.reason, r.reference].filter(Boolean).join(' · ') || null, width: 24 },
]

const rotationCols: ReportColumn<RotationRow>[] = [
  { header: 'Producto', value: (r) => r.itemName, width: 32 },
  { header: 'Unidades vendidas', value: (r) => r.unitsSold, type: 'number' },
  { header: 'Ventas', value: (r) => r.operations, type: 'number' },
  { header: 'Venta neta', value: (r) => r.netSales, type: 'money' },
  { header: 'Existencia actual', value: (r) => r.currentStock, type: 'number' },
]

export function InventoryReportView({ from, to, branchId }: { from: string; to: string; branchId: string | null }) {
  const [sub, setSub] = useState<Sub>('existencias')
  const { multiWarehouse } = useSite()
  const moveColumns = movementCols.filter((c) => multiWarehouse || c.header !== 'Almacén')
  const stock = useStock()
  const movements = useMovements({ from, to })
  const rotation = useRotation({ from, to, branchId })
  const head = (t: string) => [t, `Período: ${periodLabel(from, to)}`]

  const items = useMemo(
    () =>
      summarizeStock(
        (stock.data ?? []).filter((r) => !branchId || r.branchId === branchId),
        null,
      ),
    [stock.data, branchId],
  )
  const moves = useMemo(
    () =>
      (movements.data ?? []).filter(
        (m) => !branchId || (stock.data ?? []).some((s) => s.warehouseId === m.warehouseId && s.branchId === branchId),
      ),
    [movements.data, stock.data, branchId],
  )
  const valued = items.filter((i) => i.costStatus === 'valorado')
  const pending = items.filter((i) => i.costStatus === 'pendiente')
  const alerts = items.filter((i) => i.state === 'agotado' || i.state === 'bajo_minimo')
  const totalIn = moves.reduce((a, m) => a + Number(m.quantityIn ?? 0), 0)
  const totalOut = moves.reduce((a, m) => a + Number(m.quantityOut ?? 0), 0)
  const rows = rotation.data ?? []
  const noSales = rows.filter((r) => Number(r.unitsSold) === 0 && Number(r.currentStock) > 0)

  const stockTiles = (
    <div className="doc-kpis grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4 print:gap-2">
      <StatTile label="Artículos" value={items.length} />
      <StatTile
        label="Valor al costo"
        value={formatCurrency(valued.reduce((a, i) => a + (i.value ?? 0), 0))}
        hint={pending.length ? `${pending.length} con costo pendiente (no incluidos)` : undefined}
      />
      <StatTile label="Por reponer o agotados" value={alerts.length} />
      <StatTile label="Sin conteo inicial" value={items.filter((i) => i.state === 'sin_conteo').length} />
    </div>
  )
  const moveTiles = (
    <div className="doc-kpis grid grid-cols-2 gap-3 lg:grid-cols-3 print:grid-cols-3 print:gap-2">
      <StatTile label="Movimientos" value={moves.length} />
      <StatTile label="Unidades que entraron" value={totalIn.toLocaleString('es-NI')} />
      <StatTile label="Unidades que salieron" value={totalOut.toLocaleString('es-NI')} />
    </div>
  )
  const moveTotals = ['Total', null, null, null, null, totalIn, totalOut, null, null]
  const rotationTiles = (
    <div className="doc-kpis grid grid-cols-2 gap-3 lg:grid-cols-3 print:grid-cols-3 print:gap-2">
      <StatTile label="Más vendido" value={rows[0] && Number(rows[0].unitsSold) > 0 ? rows[0].itemName : '—'} />
      <StatTile label="Productos sin ventas (con existencia)" value={noSales.length} />
    </div>
  )

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl label="Reporte de inventario" value={sub} onChange={setSub} options={SUBS} />
        {sub === 'existencias' && (
          <ReportActions
            title="Existencias valoradas"
            from={from}
            to={to}
            disabled={!stock.data}
            printContent={() => (
              <>
                {stockTiles}
                <p className="text-xs text-ink-600">Las existencias son las actuales; el período no las modifica.</p>
                <ReportTable
                  caption="Existencias por artículo"
                  columns={stockCols}
                  rows={items}
                  getKey={(r) => r.itemId}
                />
              </>
            )}
            sheets={() => [
              sheet({
                name: 'Existencias',
                title: head('Existencias valoradas (al día de hoy)'),
                columns: toExcelColumns(stockCols),
                rows: items,
              }),
            ]}
          />
        )}
        {sub === 'movimientos' && (
          <ReportActions
            title="Movimientos de inventario"
            from={from}
            to={to}
            disabled={!movements.data}
            printContent={() => (
              <>
                {moveTiles}
                <ReportTable
                  caption="Entradas, salidas, ventas y transferencias"
                  columns={moveColumns}
                  rows={moves}
                  getKey={(r) => String(r.id)}
                  totals={moveTotals}
                />
              </>
            )}
            sheets={() => [
              sheet({
                name: 'Movimientos',
                title: head('Movimientos de inventario'),
                columns: toExcelColumns(moveColumns),
                rows: moves,
              }),
            ]}
          />
        )}
        {sub === 'rotacion' && (
          <ReportActions
            title="Rotación de productos"
            from={from}
            to={to}
            disabled={!rotation.data}
            printContent={() => (
              <>
                {rotationTiles}
                <ReportTable
                  caption="Productos por unidades vendidas (alta a baja rotación)"
                  columns={rotationCols}
                  rows={rows}
                  getKey={(r) => r.itemId}
                />
              </>
            )}
            sheets={() => [
              sheet({
                name: 'Rotación',
                title: head('Rotación de productos'),
                columns: toExcelColumns(rotationCols),
                rows,
              }),
            ]}
          />
        )}
      </div>

      {sub === 'existencias' && (
        <QueryState query={stock}>
          {() => (
            <>
              {stockTiles}
              <p className="-mt-2 text-xs text-ink-500">
                Las existencias son las actuales; el período no las modifica.
              </p>
              <ReportTable
                caption="Existencias por artículo"
                columns={stockCols}
                rows={items}
                getKey={(r) => r.itemId}
              />
            </>
          )}
        </QueryState>
      )}

      {sub === 'movimientos' && (
        <QueryState query={movements}>
          {() => (
            <>
              {moveTiles}
              <ReportTable
                caption="Entradas, salidas, ventas y transferencias"
                columns={moveColumns}
                rows={moves}
                getKey={(r) => String(r.id)}
                totals={moveTotals}
              />
            </>
          )}
        </QueryState>
      )}

      {sub === 'rotacion' && (
        <QueryState query={rotation}>
          {() => (
            <>
              {rotationTiles}
              <ReportTable
                caption="Productos por unidades vendidas (alta a baja rotación)"
                columns={rotationCols}
                rows={rows}
                getKey={(r) => r.itemId}
              />
            </>
          )}
        </QueryState>
      )}
    </div>
  )
}
