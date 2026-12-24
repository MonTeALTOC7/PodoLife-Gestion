import { DocumentKpis } from '@/components/print/PrintDocument'
import { QueryState } from '@/components/ui/QueryState'
import { usePayrollRuns } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { formatCurrency, formatDateKey } from '@/lib/format'
import { ReportActions } from './ReportActions'
import { payrollRows, type PayrollRow as Row } from './payroll-rows'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const short = (k: string) => formatDateKey(k, { day: 'numeric', month: 'short' })

const columns: ReportColumn<Row>[] = [
  { header: 'Comprobante', value: (r) => r.slipNumber, nowrap: true },
  { header: 'Colaborador', value: (r) => r.staffName, width: 24 },
  { header: 'Período', value: (r) => `${short(r.periodStart)} – ${short(r.periodEnd)}`, width: 18 },
  { header: 'Días', value: (r) => r.days, type: 'number' },
  { header: 'Ordinario', value: (r) => r.ordinaryAmount, type: 'money' },
  { header: 'Comisiones', value: (r) => r.commissionsAmount, type: 'money' },
  { header: 'Extras y bonos', value: (r) => r2(Number(r.extrasAmount) + Number(r.bonusAmount)), type: 'money' },
  { header: 'INSS e IR', value: (r) => r2(Number(r.inssAmount ?? 0) + Number(r.irAmount ?? 0)), type: 'money' },
  { header: 'Total deducciones', value: (r) => r.deductionsAmount, type: 'money' },
  { header: 'Neto', value: (r) => r.netAmount, type: 'money' },
  { header: 'Pagado', value: (r) => r.paid, type: 'money' },
  { header: 'Pendiente', value: (r) => r.pending, type: 'money' },
]

export function PayrollReportView({ from, to }: { from: string; to: string }) {
  const query = usePayrollRuns()
  return (
    <QueryState query={query}>
      {(runs) => {
        const rows = payrollRows(runs, from, to)
        const sum = (f: (r: Row) => string | number) => r2(rows.reduce((a, r) => a + Number(f(r)), 0))
        const totals = [
          'Total',
          null,
          null,
          null,
          sum((r) => r.ordinaryAmount),
          sum((r) => r.commissionsAmount),
          sum((r) => Number(r.extrasAmount) + Number(r.bonusAmount)),
          sum((r) => Number(r.inssAmount ?? 0) + Number(r.irAmount ?? 0)),
          sum((r) => r.deductionsAmount),
          sum((r) => r.netAmount),
          sum((r) => r.paid),
          sum((r) => r.pending),
        ]
        const kpis = [
          { label: 'Devengado', value: formatCurrency(sum((r) => r.grossAmount)) },
          { label: 'Neto', value: formatCurrency(sum((r) => r.netAmount)), strong: true },
          { label: 'Pagado', value: formatCurrency(sum((r) => r.paid)) },
          { label: 'Pendiente', value: formatCurrency(sum((r) => r.pending)) },
        ]
        const table = (
          <ReportTable
            caption="Planilla por colaborador"
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            totals={rows.length ? totals : undefined}
            empty="No hay planillas aprobadas que terminen en este período."
          />
        )
        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-sm text-ink-600">
                Planillas cuyo período termina entre las fechas elegidas. Para semanas o quincenas, elija un rango que
                incluya su último día.
              </p>
              <ReportActions
                title="Planilla"
                from={from}
                to={to}
                printContent={() => (
                  <>
                    <DocumentKpis items={kpis} />
                    {table}
                  </>
                )}
                sheets={() => [
                  sheet({
                    name: 'Planilla',
                    title: ['Planilla', `Período: ${periodLabel(from, to)}`],
                    columns: toExcelColumns(columns),
                    rows,
                    totals,
                  }),
                ]}
              />
            </div>
            <DocumentKpis items={kpis} />
            {table}
          </div>
        )
      }}
    </QueryState>
  )
}
