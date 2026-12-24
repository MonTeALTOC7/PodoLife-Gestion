import { DocumentKpis } from '@/components/print/PrintDocument'
import { QueryState } from '@/components/ui/QueryState'
import { useCashSessions } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { clinicDateKey, formatCurrency, formatDateTime } from '@/lib/format'
import type { CashSession } from '@/types/operations'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

const columns: ReportColumn<CashSession>[] = [
  { header: 'Caja', value: (r) => r.number, nowrap: true },
  { header: 'Apertura', value: (r) => formatDateTime(r.openedAt), width: 20 },
  { header: 'Cierre', value: (r) => (r.closedAt ? formatDateTime(r.closedAt) : 'Abierta'), width: 20 },
  { header: 'Fondo', value: (r) => r.openingCash, type: 'money' },
  { header: 'Ingresos', value: (r) => r.summary?.cashIn ?? null, type: 'money' },
  { header: 'Egresos', value: (r) => r.summary?.cashOut ?? null, type: 'money' },
  { header: 'Esperado', value: (r) => r.expectedCash, type: 'money' },
  { header: 'Contado', value: (r) => r.countedCash, type: 'money' },
  { header: 'Diferencia', value: (r) => r.difference, type: 'money' },
  {
    header: 'Cierre tipo',
    value: (r) =>
      Number(r.expectedCash ?? 0) < 0
        ? 'Inconsistencia'
        : r.closeKind === 'excepcional'
          ? 'Excepcional'
          : r.status === 'cerrada'
            ? 'Normal'
            : '',
  },
]

/** Cajas abiertas en las fechas elegidas, con su arqueo. */
export function CashReportView({ from, to, branchId }: { from: string; to: string; branchId: string | null }) {
  const query = useCashSessions()
  return (
    <QueryState query={query}>
      {(sessions) => {
        const rows = sessions
          .filter((s) => {
            const day = clinicDateKey(new Date(s.openedAt))
            return day >= from && day <= to && (!branchId || s.branchId === branchId)
          })
          .sort((a, b) => a.openedAt.localeCompare(b.openedAt))
        const sum = (f: (r: CashSession) => string | null | undefined) =>
          r2(rows.reduce((a, r) => a + Number(f(r) ?? 0), 0))
        const totals = [
          'Total',
          null,
          null,
          null,
          sum((r) => r.summary?.cashIn),
          sum((r) => r.summary?.cashOut),
          null,
          null,
          sum((r) => r.difference),
          null,
        ]
        const kpis = [
          { label: 'Cajas', value: String(rows.length) },
          { label: 'Ingresos (cajas cerradas)', value: formatCurrency(totals[4] as number) },
          { label: 'Egresos (cajas cerradas)', value: formatCurrency(totals[5] as number) },
          { label: 'Diferencias acumuladas', value: formatCurrency(totals[8] as number), strong: true },
        ]
        const table = (
          <ReportTable
            caption="Cajas y arqueos"
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            totals={rows.length ? totals : undefined}
            empty="No se abrió ninguna caja en el período."
          />
        )
        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-sm text-ink-600">
                Ingresos y egresos se muestran cuando la caja ya está cerrada.
              </p>
              <ReportActions
                title="Cajas y arqueos"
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
                    name: 'Cajas',
                    title: ['Cajas y arqueos', `Período: ${periodLabel(from, to)}`],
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
