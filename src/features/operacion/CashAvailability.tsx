import { formatCurrency } from '@/lib/format'
import type { PaymentMethod } from '@/types/domain'
import { cashShortage } from './cash-funds'

export function CashHint({
  method,
  amount,
  available,
}: {
  method: PaymentMethod | undefined
  amount: number | null
  available: number | null
}) {
  if (method?.kind !== 'efectivo' || available === null) return null
  const shortage = cashShortage(method, amount, available)
  return (
    <p className={`text-sm ${shortage ? 'font-medium text-rose-700' : 'text-ink-600'}`}>
      {shortage ??
        `Efectivo disponible en caja: ${formatCurrency(available)}${
          amount ? ` · quedarían ${formatCurrency(Math.round((available - amount) * 100) / 100)}` : ''
        }.`}
    </p>
  )
}
