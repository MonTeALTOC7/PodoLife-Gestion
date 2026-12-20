import { useMemo } from 'react'
import { useReviewFlags } from '@/data/queries'
import { formatCurrency } from '@/lib/format'
import type { ReviewFlag, ReviewReason } from '@/types/domain'

export const REASON_LABEL: Record<ReviewReason, string> = {
  ausente: 'Sin dato en la fuente',
  conflicto: 'Valores contradictorios',
  variable: 'Variable en la fuente',
  inferido: 'Inferido: confirmar',
  observado: 'Por confirmar',
}

export const FIELD_LABEL: Record<string, string> = {
  sale_price: 'Precio de venta',
  price: 'Tarifa',
  duration_minutes: 'Duración',
  monthly_base_salary: 'Base salarial',
  is_technician: 'Atiende pacientes',
  rate: 'Porcentaje de comisión',
  activation: 'Activación (confirmar base de cálculo)',
  salary_day_divisor: 'Divisor diario de salario',
  commission_unclassified: 'Comisiones sin destino',
}

/** Señales abiertas de la carga inicial, indexadas por registro (source_key). */
export function useOpenFlags() {
  const query = useReviewFlags()
  return useMemo(() => {
    const open = (query.data ?? []).filter((f) => !f.resolvedAt)
    const byKey = new Map<string, ReviewFlag[]>()
    for (const f of open) {
      if (!f.entityKey) continue
      byKey.set(f.entityKey, [...(byKey.get(f.entityKey) ?? []), f])
    }
    const find = (key: string | null, field: string) =>
      key ? byKey.get(key)?.find((f) => f.field === field) : undefined
    return { open, byKey, find, isLoading: query.isLoading }
  }, [query.data, query.isLoading])
}

export const isMoneyField = (field: string) =>
  field === 'sale_price' || field === 'price' || field === 'monthly_base_salary'

export function formatObserved(flag: ReviewFlag): string {
  if (!flag.observed.length) return ''
  if (flag.field === 'rate') return flag.observed.map((r) => `${Math.round(r * 10000) / 100} %`).join(' / ')
  return flag.observed.map((v) => (isMoneyField(flag.field) ? formatCurrency(v) : String(v))).join(' / ')
}
