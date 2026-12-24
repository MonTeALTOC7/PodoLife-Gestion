import { Alert } from '@/components/ui/Alert'
import { DocumentKpis } from '@/components/print/PrintDocument'
import { QueryState } from '@/components/ui/QueryState'
import { useManagementReport } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { formatCurrency } from '@/lib/format'
import type { ManagementReport } from '@/types/operations'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'
import { cashFlowRows, cashTotals, operatingResult, type FlowRow } from './management'

interface Line {
  concept: string
  amount: number | string
}

const resultCols: ReportColumn<Line>[] = [
  { header: 'Concepto', value: (r) => r.concept, width: 40 },
  { header: 'Monto', value: (r) => r.amount, type: 'money' },
]
const flowCols: ReportColumn<FlowRow>[] = [
  { header: 'Concepto', value: (r) => r.concept, width: 34 },
  { header: 'Medio', value: (r) => r.method, width: 20 },
  { header: 'Entradas', value: (r) => r.in, type: 'money' },
  { header: 'Salidas', value: (r) => r.out, type: 'money' },
  { header: 'Neto', value: (r) => r.net, type: 'money' },
]

const pendingLines = (p: ManagementReport['pending']): Line[] => [
  { concept: 'Por pagar a proveedores', amount: p.payables },
  { concept: 'Salarios por pagar', amount: p.salaries },
  { concept: 'Adelantos por descontar (a favor de la clínica)', amount: p.advances },
  { concept: 'Comisiones aún no liquidadas', amount: p.commissions },
  { concept: 'Gastos pendientes de pago', amount: p.obligations },
  { concept: 'INSS e IR retenidos por enterar', amount: p.withholdings },
]

/** Resultado generado, dinero que se movió y saldos pendientes: tres cosas distintas. */
export function ManagementReportView({ from, to }: { from: string; to: string }) {
  const query = useManagementReport({ from, to })
  const head = (title: string) => [title, `Período: ${periodLabel(from, to)}`]
  return (
    <QueryState query={query}>
      {(data) => {
        const result = operatingResult(data.results)
        const flows = cashFlowRows(data.flows)
        const totals = cashTotals(data.flows)
        const incomplete = data.results.linesWithoutCost > 0
        const kpis = [
          { label: 'Ventas del período', value: formatCurrency(data.results.sales) },
          { label: 'Costos, gastos y personal', value: formatCurrency(result.outlays) },
          {
            label: incomplete ? 'Resultado operativo (incompleto)' : 'Resultado operativo',
            value: formatCurrency(result.value),
            strong: true,
          },
          { label: 'Variación de dinero', value: formatCurrency(totals.net) },
        ]
        const note = (
          <p className="text-xs text-ink-600">
            El resultado operativo es una utilidad estimada, no contable ni fiscal: resta a las ventas el costo de lo
            vendido y de los insumos usados, los gastos pagados, los salarios completos (antes de INSS e IR) de
            planillas cuyo período termina en estas fechas y las comisiones. No incluye aportes patronales, impuestos ni
            depreciación. Las compras no se restan: son inventario hasta que se venden o se usan. Aportes y retiros del
            propietario mueven dinero, pero no son ingresos ni gastos; los gastos pendientes figuran en cuentas
            pendientes.
          </p>
        )
        const warning = incomplete && (
          <Alert tone="warning" title="Resultado incompleto">
            {data.results.linesWithoutCost} salida(s) de inventario no tienen costo registrado, por lo que el resultado
            está sobrestimado. No es una utilidad confirmada.
          </Alert>
        )
        const body = (
          <>
            {warning}
            <ReportTable
              caption="Resultado operativo"
              columns={resultCols}
              rows={result.lines}
              getKey={(r) => r.concept}
              totals={['Resultado operativo', result.value]}
            />
            {note}
            <ReportTable
              caption="Flujo de dinero por concepto y medio"
              columns={flowCols}
              rows={flows}
              getKey={(r) => `${r.concept}|${r.method}`}
              totals={flows.length ? ['Total', null, totals.in, totals.out, totals.net] : undefined}
              empty="No hubo movimientos de dinero en el período."
            />
            <ReportTable
              caption="Cuentas pendientes a la fecha de emisión"
              columns={resultCols}
              rows={pendingLines(data.pending)}
              getKey={(r) => r.concept}
            />
            <p className="text-sm text-ink-600">
              Atenciones finalizadas sin cobrar: <strong>{data.pending.uncollectedVisits}</strong> · Compras del
              período: <strong>{formatCurrency(data.results.purchases)}</strong>
            </p>
          </>
        )
        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-sm text-ink-600">
                Ganar y cobrar no es lo mismo: compare el resultado con el dinero que se movió.
              </p>
              <ReportActions
                title="Reporte gerencial"
                from={from}
                to={to}
                printContent={() => (
                  <>
                    <DocumentKpis items={kpis} />
                    {body}
                  </>
                )}
                sheets={() => [
                  sheet({
                    name: 'Resultado',
                    title: head('Resultado operativo' + (incomplete ? ' (incompleto)' : '')),
                    columns: toExcelColumns(resultCols),
                    rows: result.lines,
                    totals: ['Resultado operativo', result.value],
                  }),
                  sheet({
                    name: 'Flujo de dinero',
                    title: head('Flujo de dinero'),
                    columns: toExcelColumns(flowCols),
                    rows: flows,
                    totals: ['Total', null, totals.in, totals.out, totals.net],
                  }),
                  sheet({
                    name: 'Pendientes',
                    title: head('Cuentas pendientes'),
                    columns: toExcelColumns(resultCols),
                    rows: pendingLines(data.pending),
                  }),
                ]}
              />
            </div>
            <DocumentKpis items={kpis} />
            {body}
          </div>
        )
      }}
    </QueryState>
  )
}
