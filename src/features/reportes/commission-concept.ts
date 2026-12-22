import { formatDateKey } from '@/lib/format'
import type { CommissionEntryRow } from '@/types/domain'

/**
 * Concepto de la comisión. Si se cobró una atención de otro día, se agrega su fecha: la comisión
 * se reconoce en la fecha del cobro («Fecha»), pero conserva el vínculo con la atención original.
 */
export function commissionConcept(r: Pick<CommissionEntryRow, 'description' | 'attentionDate' | 'businessDate'>) {
  if (!r.attentionDate || r.attentionDate === r.businessDate) return r.description
  return `${r.description} · atención del ${formatDateKey(r.attentionDate, { day: 'numeric', month: 'short', year: 'numeric' })}`
}
