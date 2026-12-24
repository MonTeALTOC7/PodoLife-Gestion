import { StatTile } from '@/features/catalogs/CatalogToolbar'
import { QueryState } from '@/components/ui/QueryState'
import { useExpenses, usePurchases, usePurchasesExpensesReport } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import type { Expense, Purchase, PurchasesExpensesReport } from '@/types/operations'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

type Category = PurchasesExpensesReport['byCategory'][number]
type Supplier = PurchasesExpensesReport['bySupplier'][number]
type Payable = PurchasesExpensesReport['payables'][number] & { days: number }

const r2 = (n: number) => Math.round(n * 100) / 100
const sum = <T,>(rows: readonly T[], f: (r: T) => string | number) => r2(rows.reduce((a, r) => a + Number(f(r)), 0))
const shortDate = (k: string) => formatDateKey(k, { day: 'numeric', month: 'short', year: 'numeric' })
const daysBetween = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000))

const categoryCols: ReportColumn<Category>[] = [
  { header: 'Categoría', value: (r) => r.category, width: 28 },
  { header: 'Gastos', value: (r) => r.count, type: 'number' },
  { header: 'Monto', value: (r) => r.amount, type: 'money' },
]
const supplierCols: ReportColumn<Supplier>[] = [
  { header: 'Proveedor', value: (r) => r.supplier, width: 28 },
  { header: 'Compras', value: (r) => r.count, type: 'number' },
  { header: 'Monto', value: (r) => r.amount, type: 'money' },
]
const payableCols: ReportColumn<Payable>[] = [
  { header: 'Compra', value: (r) => r.number, nowrap: true },
  { header: 'Proveedor', value: (r) => r.supplier, width: 26 },
  { header: 'Fecha', value: (r) => r.date, render: (r) => shortDate(r.date), width: 14, nowrap: true },
  { header: 'Días', value: (r) => r.days, type: 'number' },
  { header: 'Total', value: (r) => r.total, type: 'money' },
  { header: 'Saldo', value: (r) => r.balance, type: 'money' },
]
const purchaseCols: ReportColumn<Purchase>[] = [
  { header: 'Fecha', value: (r) => r.businessDate, render: (r) => shortDate(r.businessDate), width: 14, nowrap: true },
  { header: 'Compra', value: (r) => r.number, nowrap: true },
  { header: 'Proveedor', value: (r) => r.supplierName, width: 26 },
  { header: 'Factura', value: (r) => r.invoiceRef ?? '', nowrap: true },
  {
    header: 'Estado',
    value: (r) => (r.status === 'anulada' ? 'Anulada' : Number(r.balance) > 0 ? 'Al crédito' : 'Pagada'),
  },
  { header: 'Total', value: (r) => r.total, type: 'money' },
  { header: 'Pagado', value: (r) => r.paid, type: 'money' },
  { header: 'Saldo', value: (r) => (r.status === 'anulada' ? 0 : r.balance), type: 'money' },
]
const expenseCols: ReportColumn<Expense>[] = [
  { header: 'Fecha', value: (r) => r.businessDate, render: (r) => shortDate(r.businessDate), width: 14, nowrap: true },
  { header: 'Gasto', value: (r) => r.number, nowrap: true },
  { header: 'Categoría', value: (r) => r.category, width: 20 },
  { header: 'Descripción', value: (r) => r.description, width: 30 },
  { header: 'Proveedor', value: (r) => r.supplierName ?? '' },
  { header: 'Medio de pago', value: (r) => r.paymentMethodName },
  { header: 'Estado', value: (r) => (r.status === 'anulado' ? 'Anulado' : 'Registrado') },
  { header: 'Monto', value: (r) => r.amount, type: 'money' },
]

interface Data {
  report: PurchasesExpensesReport
  purchases: Purchase[]
  expenses: Expense[]
}

/** Compras, gastos y cuentas por pagar del período (las anuladas se listan pero no se suman). */
export function PurchasesExpensesReportView({
  from,
  to,
  branchId,
}: {
  from: string
  to: string
  branchId: string | null
}) {
  const report = usePurchasesExpensesReport({ from, to, branchId })
  const purchases = usePurchases({ from, to })
  const expenses = useExpenses({ from, to })
  const queries = [report, purchases, expenses]
  const combined = {
    data:
      report.data && purchases.data && expenses.data
        ? {
            report: report.data,
            purchases: purchases.data.filter((p) => !branchId || p.branchId === branchId),
            expenses: expenses.data.filter((e) => !branchId || e.branchId === branchId),
          }
        : undefined,
    isPending: queries.some((q) => q.isPending),
    isError: queries.some((q) => q.isError),
    error: queries.find((q) => q.isError)?.error,
    isFetching: queries.some((q) => q.isFetching),
    refetch: () => queries.forEach((q) => void q.refetch()),
  }
  const title = 'Compras, gastos y cuentas por pagar'

  return (
    <QueryState<Data> query={combined}>
      {({ report: data, purchases: purchaseRows, expenses: expenseRows }) => {
        const today = clinicDateKey()
        const payables: Payable[] = data.payables.map((p) => ({ ...p, days: daysBetween(p.date, today) }))
        const payableTotal = sum(payables, (p) => p.balance)
        const head = [title, `Período: ${periodLabel(from, to)}`]
        const activePurchases = purchaseRows.filter((p) => p.status !== 'anulada')
        const activeExpenses = expenseRows.filter((e) => e.status !== 'anulado')
        const purchaseTotals = [
          'Total (sin anuladas)',
          null,
          null,
          null,
          null,
          sum(activePurchases, (p) => p.total),
          sum(activePurchases, (p) => p.paid),
          sum(activePurchases, (p) => p.balance),
        ]
        const expenseTotals = [
          'Total (sin anulados)',
          null,
          null,
          null,
          null,
          null,
          null,
          sum(activeExpenses, (e) => e.amount),
        ]
        const summary = (
          <div className="doc-kpis grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4 print:gap-2">
            <StatTile
              label="Compras"
              value={formatCurrency(data.purchasesTotal)}
              hint={`${data.purchasesCount} compra(s)`}
            />
            <StatTile
              label="Gastos"
              value={formatCurrency(data.expensesTotal)}
              hint={`${data.expensesCount} gasto(s)`}
            />
            <StatTile
              label="Compras + gastos"
              value={formatCurrency(r2(Number(data.purchasesTotal) + Number(data.expensesTotal)))}
            />
            <StatTile
              label="Cuentas por pagar"
              value={formatCurrency(payableTotal)}
              hint={`${payables.length} compra(s) con saldo, a hoy`}
            />
          </div>
        )
        const tables = (screen: boolean) => (
          <>
            <div className="grid gap-5 xl:grid-cols-2">
              <ReportTable
                caption="Gastos por categoría"
                columns={categoryCols}
                rows={data.byCategory}
                getKey={(r) => r.category}
                totals={data.byCategory.length ? ['Total', data.expensesCount, data.expensesTotal] : undefined}
                empty="No hay gastos en el período."
              />
              <ReportTable
                caption="Compras por proveedor"
                columns={supplierCols}
                rows={data.bySupplier}
                getKey={(r) => r.supplier}
                totals={data.bySupplier.length ? ['Total', data.purchasesCount, data.purchasesTotal] : undefined}
                empty="No hay compras en el período."
              />
            </div>
            <ReportTable
              caption="Cuentas por pagar (saldo a hoy, de cualquier fecha)"
              columns={payableCols}
              rows={payables}
              getKey={(r) => r.purchaseId}
              totals={
                payables.length ? ['Total', null, null, null, sum(payables, (p) => p.total), payableTotal] : undefined
              }
              empty="No hay compras pendientes de pago."
            />
            <ReportTable
              caption="Detalle de compras"
              columns={purchaseCols}
              rows={purchaseRows}
              getKey={(r) => r.id}
              totals={purchaseRows.length ? purchaseTotals : undefined}
              empty={screen ? 'No hay compras en el período. Se registran en Compras.' : 'Sin compras.'}
            />
            <ReportTable
              caption="Detalle de gastos"
              columns={expenseCols}
              rows={expenseRows}
              getKey={(r) => r.id}
              totals={expenseRows.length ? expenseTotals : undefined}
              empty={screen ? 'No hay gastos en el período. Se registran en Gastos.' : 'Sin gastos.'}
            />
          </>
        )
        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-sm text-ink-600">
                Las compras y los gastos anulados aparecen en el detalle, pero no se suman. Las cuentas por pagar
                muestran el saldo pendiente a hoy.
              </p>
              <ReportActions
                title={title}
                from={from}
                to={to}
                printContent={() => (
                  <>
                    {summary}
                    {tables(false)}
                  </>
                )}
                sheets={() => [
                  sheet({
                    name: 'Resumen',
                    title: head,
                    columns: [
                      { header: 'Concepto', value: (r: [string, string | number]) => r[0], width: 34 },
                      { header: 'Valor', value: (r) => r[1], type: 'money', width: 16 },
                    ],
                    rows: [
                      ['Compras del período', data.purchasesTotal],
                      ['Gastos del período', data.expensesTotal],
                      ['Compras + gastos', r2(Number(data.purchasesTotal) + Number(data.expensesTotal))],
                      ['Cuentas por pagar (saldo a hoy)', payableTotal],
                    ] as [string, string | number][],
                  }),
                  sheet({
                    name: 'Gastos por categoría',
                    title: head,
                    columns: toExcelColumns(categoryCols),
                    rows: data.byCategory,
                  }),
                  sheet({
                    name: 'Compras por proveedor',
                    title: head,
                    columns: toExcelColumns(supplierCols),
                    rows: data.bySupplier,
                  }),
                  sheet({
                    name: 'Cuentas por pagar',
                    title: [title, `Saldo al ${shortDate(today)}`],
                    columns: toExcelColumns(payableCols),
                    rows: payables,
                  }),
                  sheet({
                    name: 'Compras',
                    title: head,
                    columns: toExcelColumns(purchaseCols),
                    rows: purchaseRows,
                    totals: purchaseRows.length ? purchaseTotals : undefined,
                  }),
                  sheet({
                    name: 'Gastos',
                    title: head,
                    columns: toExcelColumns(expenseCols),
                    rows: expenseRows,
                    totals: expenseRows.length ? expenseTotals : undefined,
                  }),
                ]}
              />
            </div>
            {summary}
            {tables(true)}
          </div>
        )
      }}
    </QueryState>
  )
}
