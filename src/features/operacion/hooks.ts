import { useState } from 'react'
import { useBranches, usePaymentMethods } from '@/data/queries'
import type { PaymentMethod } from '@/types/domain'

/** Medios de pago activos, en el orden configurado. */
export function useActiveMethods(): PaymentMethod[] {
  const methods = usePaymentMethods()
  return (methods.data ?? []).filter((m) => m.isActive).sort((a, b) => a.sortOrder - b.sortOrder)
}

/** Sucursal de trabajo: si hay una sola, se usa sin preguntar. */
export function useBranchChoice() {
  const branches = useBranches()
  const active = (branches.data ?? []).filter((b) => b.isActive)
  const [choice, setChoice] = useState<string | null>(null)
  const branch = active.find((b) => b.id === choice) ?? active[0] ?? null
  return { branches: active, branch, setBranchId: setChoice, isPending: branches.isPending }
}
