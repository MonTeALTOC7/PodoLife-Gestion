import { Link } from 'react-router'
import { Card } from '@/components/ui/Card'
import { useManagementReport } from '@/data/queries'
import { clinicDateKey, formatCurrency } from '@/lib/format'

/** Lo que falta cobrar y pagar, sin importar el período: cada cifra lleva a donde se resuelve. */
export function PendingBalances() {
  const today = clinicDateKey()
  const report = useManagementReport({ from: today, to: today })
  const pending = report.data?.pending
  if (!pending) return null
  const items = [
    { to: '/ventas', label: 'Atenciones por cobrar', value: String(pending.uncollectedVisits) },
    { to: '/compras', label: 'Por pagar a proveedores', value: formatCurrency(pending.payables) },
    { to: '/planilla', label: 'Salarios por pagar', value: formatCurrency(pending.salaries) },
    { to: '/gastos', label: 'Gastos pendientes de pago', value: formatCurrency(pending.obligations) },
  ]
  return (
    <Card className="grid grid-cols-2 gap-px overflow-hidden bg-line p-0 lg:grid-cols-4">
      {items.map((i) => (
        <Link key={i.label} to={i.to} className="bg-surface px-4 py-3 hover:bg-ink-50 focus-visible:bg-ink-50">
          <p className="text-xs text-ink-500">{i.label}</p>
          <p className="font-display text-lg font-semibold tabular-nums">{i.value}</p>
        </Link>
      ))}
    </Card>
  )
}
