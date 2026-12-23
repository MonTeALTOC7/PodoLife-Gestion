import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useGateway } from '@/data/GatewayContext'
import { queryKeys } from '@/data/queries'

/** Qué consultas quedan desactualizadas cuando cambia cada tabla. */
export const TABLE_QUERY_KEYS: Record<string, QueryKey[]> = {
  clinic_settings: [queryKeys.settings],
  branches: [queryKeys.branches],
  warehouses: [queryKeys.warehouses],
  payment_methods: [queryKeys.paymentMethods],
  staff_members: [queryKeys.staff],
  staff_compensation: [queryKeys.staff, ['catalog', 'compensation'], ['catalog', 'versions', 'salary']],
  service_categories: [queryKeys.services, queryKeys.serviceCategories],
  services: [queryKeys.services],
  service_prices: [queryKeys.services, ['catalog', 'versions', 'service']],
  service_staff: [queryKeys.services],
  items: [queryKeys.items],
  item_prices: [queryKeys.items, ['catalog', 'versions', 'item']],
  commission_rules: [queryKeys.commissionRules],
  patients: [queryKeys.patients, queryKeys.agenda],
  appointments: [queryKeys.agenda, queryKeys.patients],
  appointment_events: [['agenda', 'events']],
  appointment_reminders: [queryKeys.reminders],
  reminder_settings: [queryKeys.reminderSettings, queryKeys.reminders],
  staff_schedules: [queryKeys.schedules],
  staff_time_off: [queryKeys.timeOff],
  catalog_review_flags: [queryKeys.reviewFlags],
  import_runs: [queryKeys.importRuns],
  stock_balances: [queryKeys.stock, queryKeys.reports],
  stock_lot_balances: [queryKeys.stock],
  stock_lots: [queryKeys.stock],
  inventory_documents: [queryKeys.reports],
  inventory_movements: [queryKeys.stock, queryKeys.reports],
  sales: [queryKeys.sales, queryKeys.reports, ['commerce', 'ops'], queryKeys.pendingCharges],
  sale_lines: [queryKeys.sales, queryKeys.reports],
  sale_payments: [queryKeys.sales, queryKeys.reports],
  commission_entries: [queryKeys.reports, ['commerce', 'ops']],
  // Fases 4 y 5: caja, compras, gastos y planilla.
  suppliers: [['commerce', 'ops']],
  cash_sessions: [['commerce', 'ops']],
  cash_movements: [['commerce', 'ops']],
  cash_count_attempts: [['commerce', 'ops']],
  cash_alerts: [['commerce', 'ops']],
  patient_visit_notes: [['patients']],
  expenses: [['commerce', 'ops']],
  purchases: [['commerce', 'ops']],
  purchase_payments: [['commerce', 'ops']],
  payroll_advances: [['commerce', 'ops']],
  payroll_runs: [['commerce', 'ops']],
  payroll_lines: [['commerce', 'ops']],
  payroll_payments: [['commerce', 'ops']],
}

/**
 * Sincronización entre dispositivos: un cambio guardado en otro equipo invalida las consultas
 * afectadas y la vista se actualiza sin recargar. Los cambios en ráfaga (p. ej. la carga inicial)
 * se agrupan en una sola actualización.
 */
export function useRealtimeSync() {
  const gateway = useGateway()
  const qc = useQueryClient()
  useEffect(() => {
    const pending = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      const keys = new Map<string, QueryKey>()
      for (const table of pending) for (const key of TABLE_QUERY_KEYS[table] ?? []) keys.set(JSON.stringify(key), key)
      pending.clear()
      for (const key of keys.values()) void qc.invalidateQueries({ queryKey: key })
    }
    const unsubscribe = gateway.subscribe((table) => {
      pending.add(table)
      clearTimeout(timer)
      timer = setTimeout(flush, 250)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [gateway, qc])
}
