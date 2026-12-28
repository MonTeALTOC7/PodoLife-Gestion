import { useMemo } from 'react'
import { DocumentKpis } from '@/components/print/PrintDocument'
import { QueryState } from '@/components/ui/QueryState'
import { useCommissionEntries } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { formatCurrency, formatDateKey, formatPercent } from '@/lib/format'
import type { CommissionEntryRow } from '@/types/domain'
import { commissionConcept } from './commission-concept'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

interface StaffTotal {
  staffId: string
  name: string
  entries: number
  base: number
  services: number
  products: number
  accrued: number
  reversed: number
  net: number
}

const totalCols: ReportColumn<StaffTotal>[] = [
  { header: 'Empleado', value: (r) => r.name, width: 28 },
  { header: 'Líneas', value: (r) => r.entries, type: 'number' },
  { header: 'Base', value: (r) => r.base, type: 'money' },
  { header: 'Por servicios', value: (r) => r.services, type: 'money' },
  { header: 'Por productos', value: (r) => r.products, type: 'money' },
  { header: 'Devengado', value: (r) => r.accrued, type: 'money' },
  { header: 'Reversado (anulaciones)', value: (r) => r.reversed, type: 'money' },
  { header: 'Comisión neta', value: (r) => r.net, type: 'money' },
]

const detailCols: ReportColumn<CommissionEntryRow>[] = [
  {
    header: 'Fecha',
    value: (r) => r.businessDate,
    render: (r) => formatDateKey(r.businessDate, { day: 'numeric', month: 'short' }),
    nowrap: true,
  },
  { header: 'Empleado', value: (r) => r.staffName, width: 24 },
  { header: 'Venta', value: (r) => r.saleNumber, nowrap: true },
  { header: 'Concepto', value: commissionConcept, width: 32 },
  { header: 'Regla', value: (r) => r.ruleName, width: 22 },
  { header: 'Tasa', value: (r) => formatPercent(r.rate) },
  { header: 'Base', value: (r) => r.baseAmount, type: 'money' },
  { header: 'Comisión', value: (r) => r.amount, type: 'money' },
]

const r2 = (n: number) => Math.round(n * 100) / 100

/** Comisiones por empleado según las reglas vigentes al vender (las anulaciones restan). */
export function CommissionsReportView({ from, to }: { from: string; to: string }) {
  const query = useCommissionEntries({ from, to })
  const totals = useMemo(() => {
    const map = new Map<string, StaffTotal>()
    for (const e of query.data ?? []) {
      const t = map.get(e.staffId) ?? {
        staffId: e.staffId,
        name: e.staffName,
        entries: 0,
        base: 0,
        services: 0,
        products: 0,
        accrued: 0,
        reversed: 0,
        net: 0,
      }
      const amount = Number(e.amount)
      t.entries += 1
      if (e.appliesTo === 'producto') t.products = r2(t.products + amount)
      else t.services = r2(t.services + amount)
      if (e.entryType === 'devengo') {
        t.accrued = r2(t.accrued + amount)
        t.base = r2(t.base + Number(e.baseAmount))
      } else {
        t.reversed = r2(t.reversed - amount)
        t.base = r2(t.base + Number(e.baseAmount))
      }
      t.net = r2(t.accrued - t.reversed)
      map.set(e.staffId, t)
    }
    return [...map.values()].sort((a, b) => b.net - a.net)
  }, [query.data])
  const grand = [
    'Total',
    totals.reduce((a, t) => a + t.entries, 0),
    r2(totals.reduce((a, t) => a + t.base, 0)),
    r2(totals.reduce((a, t) => a + t.services, 0)),
    r2(totals.reduce((a, t) => a + t.products, 0)),
    r2(totals.reduce((a, t) => a + t.accrued, 0)),
    r2(totals.reduce((a, t) => a + t.reversed, 0)),
    r2(totals.reduce((a, t) => a + t.net, 0)),
  ]
  const head = ['Comisiones por empleado', `Período: ${periodLabel(from, to)}`]

  return (
    <QueryState query={query}>
      {(rows) => (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-sm text-ink-600">
              Calculadas con la regla vigente el día de cada venta. Las ventas anuladas restan su comisión. Se liquidan
              al aprobar la planilla del período. Si se cobró una atención de otro día, el concepto indica su fecha.
            </p>
            <ReportActions
              title="Comisiones por empleado"
              from={from}
              to={to}
              printContent={() => (
                <>
                  <DocumentKpis
                    items={[
                      { label: 'Base', value: formatCurrency(grand[2]) },
                      { label: 'Devengado', value: formatCurrency(grand[3]) },
                      { label: 'Reversado (anulaciones)', value: formatCurrency(grand[4]) },
                      { label: 'Comisión neta', value: formatCurrency(grand[5]), strong: true },
                    ]}
                  />
                  <ReportTable
                    caption="Resumen por empleado"
                    columns={totalCols}
                    rows={totals}
                    getKey={(r) => r.staffId}
                    totals={grand}
                  />
                  <ReportTable caption="Detalle" columns={detailCols} rows={rows} getKey={(r) => r.id} />
                </>
              )}
              sheets={() => [
                sheet({
                  name: 'Resumen',
                  title: head,
                  columns: toExcelColumns(totalCols),
                  rows: totals,
                  totals: grand,
                }),
                sheet({ name: 'Detalle', title: head, columns: toExcelColumns(detailCols), rows }),
              ]}
            />
          </div>
          <ReportTable
            caption="Resumen por empleado"
            columns={totalCols}
            rows={totals}
            getKey={(r) => r.staffId}
            totals={totals.length ? grand : undefined}
            empty="No hay comisiones en el período."
          />
          <ReportTable
            caption="Detalle de comisiones"
            columns={detailCols}
            rows={rows}
            getKey={(r) => r.id}
            empty="Sin movimientos."
          />
        </div>
      )}
    </QueryState>
  )
}
