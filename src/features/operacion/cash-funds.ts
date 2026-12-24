import { useAuth } from '@/auth/AuthContext'
import { useCashSessions, useCashSummary } from '@/data/queries'
import { formatCurrency } from '@/lib/format'
import type { PaymentMethod } from '@/types/domain'

/** Efectivo disponible en la caja abierta de la sucursal; null si no hay caja o no se puede consultar. */
export function useCashAvailable(branchId: string | null | undefined): number | null {
  const { can } = useAuth()
  const sessions = useCashSessions()
  const open = (sessions.data ?? []).find((s) => s.status === 'abierta' && s.branchId === branchId) ?? null
  const summary = useCashSummary(can('cash.read') ? (open?.id ?? null) : null)
  return open && summary.data ? Number(summary.data.expectedCash) : null
}

/**
 * Aviso antes de guardar una salida de efectivo. La base de datos vuelve a comprobarlo: esto solo
 * evita llenar el formulario para recibir el rechazo al final.
 */
export function cashShortage(method: PaymentMethod | undefined, amount: number | null, available: number | null) {
  if (method?.kind !== 'efectivo' || available === null || amount === null || amount <= available) return null
  return `No hay efectivo suficiente en la caja: disponible ${formatCurrency(Math.max(0, available))}. Déjelo pendiente o páguelo con otro medio.`
}
