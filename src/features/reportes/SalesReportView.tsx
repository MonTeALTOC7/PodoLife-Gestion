import { Info } from 'lucide-react'
import { StatTile } from '@/features/catalogs/CatalogToolbar'
import { QueryState } from '@/components/ui/QueryState'
import { useSalesReport } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { formatCurrency, formatDateKey } from '@/lib/format'
import type { SalesReport } from '@/types/domain'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

type Day = SalesReport['byDay'][number]
type Pay = SalesReport['byPayment'][number]
type Staff = SalesReport['byStaff'][number]
type Item = SalesReport['byItem'][number]
type BranchRow = SalesReport['byBranch'][number]

const sum = <T,>(rows: readonly T[], f: (r: T) => string | number | null) =>
  Math.round(rows.reduce((a, r) => a + Number(f(r) ?? 0), 0) * 100) / 100

const dayCols: ReportColumn<Day>[] = [
  {
    header: 'Día',
    value: (r) => r.day,
    render: (r) => formatDateKey(r.day, { weekday: 'short', day: 'numeric', month: 'short' }),
    width: 14,
  },
  { header: 'Ventas', value: (r) => r.operations, type: 'number' },
  { header: 'Bruto', value: (r) => r.gross, type: 'money' },
  { header: 'Descuentos', value: (r) => r.discount, type: 'money' },
  { header: 'Neto', value: (r) => r.net, type: 'money' },
]
const payCols: ReportColumn<Pay>[] = [
  { header: 'Medio de pago', value: (r) => r.name, width: 22 },
  { header: 'Ventas', value: (r) => r.operations, type: 'number' },
  { header: 'Monto', value: (r) => r.amount, type: 'money' },
]
const staffCols: ReportColumn<Staff>[] = [
  { header: 'Técnico / vendedor', value: (r) => r.name, width: 28 },
  { header: 'Servicios', value: (r) => r.services, type: 'number' },
  { header: 'Productos (u.)', value: (r) => r.productUnits, type: 'number' },
  { header: 'Venta neta', value: (r) => r.net, type: 'money' },
  { header: 'Comisión', value: (r) => r.commission, type: 'money' },
]
const itemCols: ReportColumn<Item>[] = [
  { header: 'Servicio o producto', value: (r) => r.name, width: 32 },
  { header: 'Tipo', value: (r) => (r.kind === 'servicio' ? 'Servicio' : 'Producto') },
  { header: 'Cantidad', value: (r) => r.quantity, type: 'number' },
  { header: 'Neto', value: (r) => r.net, type: 'money' },
  {
    header: 'Costo',
    value: (r) => (r.kind === 'producto' ? r.cost : null),
    type: 'money',
    render: (r) =>
      r.kind === 'servicio' ? (
        ''
      ) : r.cost === null ? (
        <span className="text-xs text-amber-800">Pendiente</span>
      ) : (
        formatCurrency(r.cost)
      ),
  },
]
const branchCols: ReportColumn<BranchRow>[] = [
  { header: 'Sucursal', value: (r) => r.name, width: 22 },
  { header: 'Ventas', value: (r) => r.operations, type: 'number' },
  { header: 'Neto', value: (r) => r.net, type: 'money' },
]

function Tables({ data }: { data: SalesReport }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <ReportTable
        caption="Ventas por día"
        columns={dayCols}
        rows={data.byDay}
        getKey={(r) => r.day}
        totals={[
          'Total',
          sum(data.byDay, (r) => r.operations),
          sum(data.byDay, (r) => r.gross),
          sum(data.byDay, (r) => r.discount),
          sum(data.byDay, (r) => r.net),
        ]}
      />
      <ReportTable
        caption="Por medio de pago"
        columns={payCols}
        rows={data.byPayment}
        getKey={(r) => r.paymentMethodId}
        totals={['Total', null, sum(data.byPayment, (r) => r.amount)]}
      />
      <ReportTable
        caption="Por técnico"
        columns={staffCols}
        rows={data.byStaff}
        getKey={(r) => r.staffId}
        totals={[
          'Total',
          sum(data.byStaff, (r) => r.services),
          sum(data.byStaff, (r) => r.productUnits),
          sum(data.byStaff, (r) => r.net),
          sum(data.byStaff, (r) => r.commission),
        ]}
      />
      <ReportTable
        caption="Por servicio y producto"
        columns={itemCols}
        rows={data.byItem}
        getKey={(r) => `${r.kind}-${r.id}`}
      />
      {data.byBranch.length > 1 && (
        <ReportTable caption="Por sucursal" columns={branchCols} rows={data.byBranch} getKey={(r) => r.branchId} />
      )}
    </div>
  )
}

function Summary({ data }: { data: SalesReport }) {
  const s = data.summary
  // Solo se calcula la ganancia si todas las líneas de producto tienen costo verificable.
  const margin =
    s.productLinesWithoutCost > 0 ? null : Math.round((Number(s.productsNet) - Number(s.productCost ?? 0)) * 100) / 100
  return (
    <div className="doc-kpis grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4 print:gap-2">
      <StatTile
        label="Ventas netas"
        value={formatCurrency(s.net)}
        hint={`Servicios ${formatCurrency(s.servicesNet)} · Productos ${formatCurrency(s.productsNet)}`}
      />
      <StatTile label="Número de ventas" value={s.operations} hint={`Promedio ${formatCurrency(s.averageTicket)}`} />
      <StatTile label="Descuentos" value={formatCurrency(s.discount)} hint={`Bruto ${formatCurrency(s.gross)}`} />
      <StatTile
        label="Ganancia en productos"
        value={margin === null ? 'Pendiente' : formatCurrency(margin)}
        hint={
          margin === null
            ? `${s.productLinesWithoutCost} línea(s) sin costo verificable`
            : `Costo ${formatCurrency(s.productCost ?? 0)}`
        }
      />
    </div>
  )
}

export function SalesReportView({ from, to, branchId }: { from: string; to: string; branchId: string | null }) {
  const query = useSalesReport({ from, to, branchId })
  const title = 'Reporte de ventas'
  return (
    <QueryState query={query}>
      {(data) => (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-600">
              Solo ventas pagadas.{' '}
              {data.summary.voidedOperations > 0 &&
                `${data.summary.voidedOperations} anulada(s) por ${formatCurrency(data.summary.voidedTotal)} no se suman.`}
            </p>
            <ReportActions
              title={title}
              from={from}
              to={to}
              printContent={() => (
                <>
                  <Summary data={data} />
                  <Tables data={data} />
                </>
              )}
              sheets={() => {
                const head = [title, `Período: ${periodLabel(from, to)}`]
                const s = data.summary
                return [
                  sheet({
                    name: 'Resumen',
                    title: head,
                    columns: [
                      { header: 'Concepto', value: (r: [string, string | number | null]) => r[0], width: 34 },
                      { header: 'Valor', value: (r) => r[1], type: 'money', width: 16 },
                    ],
                    rows: [
                      ['Ventas brutas', s.gross],
                      ['Descuentos', s.discount],
                      ['Ventas netas', s.net],
                      ['Servicios (neto)', s.servicesNet],
                      ['Productos (neto)', s.productsNet],
                      ['Costo de productos vendidos (vacío = sin costo registrado)', s.productCost],
                      ['Ticket promedio', s.averageTicket],
                      ['Ventas anuladas (monto)', s.voidedTotal],
                    ] as [string, string | number | null][],
                  }),
                  sheet({ name: 'Por día', title: head, columns: toExcelColumns(dayCols), rows: data.byDay }),
                  sheet({
                    name: 'Medios de pago',
                    title: head,
                    columns: toExcelColumns(payCols),
                    rows: data.byPayment,
                  }),
                  sheet({ name: 'Por técnico', title: head, columns: toExcelColumns(staffCols), rows: data.byStaff }),
                  sheet({
                    name: 'Servicios y productos',
                    title: head,
                    columns: toExcelColumns(itemCols),
                    rows: data.byItem,
                  }),
                  ...(data.byBranch.length > 1
                    ? [
                        sheet({
                          name: 'Por sucursal',
                          title: head,
                          columns: toExcelColumns(branchCols),
                          rows: data.byBranch,
                        }),
                      ]
                    : []),
                ]
              }}
            />
          </div>
          <Summary data={data} />
          {data.summary.productLinesWithoutCost > 0 && (
            <p className="flex items-start gap-2 text-xs text-ink-600">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-800" />
              Algunos productos vendidos no tienen costo de compra registrado; la ganancia queda pendiente hasta
              registrar entradas con costo. No se estiman costos.
            </p>
          )}
          <Tables data={data} />
        </div>
      )}
    </QueryState>
  )
}
