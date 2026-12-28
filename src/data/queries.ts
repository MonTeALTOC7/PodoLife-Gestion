import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { useToast } from '@/components/ui/Toast'
import type { ClinicSettingsInput, SalesQuery, VersionedTarget } from '@/types/domain'
import { toAppError } from './errors'
import type { CrudRepository, InstantRange, PatientSearch, PendingChargesQuery } from './gateway'
import { useGateway } from './GatewayContext'

export const queryKeys = {
  ping: ['ping'] as const,
  settings: ['settings'] as const,
  branches: ['branches'] as const,
  warehouses: ['warehouses'] as const,
  paymentMethods: ['payment-methods'] as const,
  staff: ['catalog', 'staff'] as const,
  services: ['catalog', 'services'] as const,
  items: ['catalog', 'items'] as const,
  importRuns: ['catalog', 'import-runs'] as const,
  units: ['catalog', 'units'] as const,
  compensation: (staffId: string) => ['catalog', 'compensation', staffId] as const,
  commissionRules: ['catalog', 'commission-rules'] as const,
  reviewFlags: ['catalog', 'review-flags'] as const,
  serviceCategories: ['catalog', 'service-categories'] as const,
  versions: (target: VersionedTarget, id: string) => ['catalog', 'versions', target, id] as const,
  patients: ['patients'] as const,
  patient: (id: string) => ['patients', id] as const,
  patientAppointments: (id: string) => ['patients', id, 'appointments'] as const,
  agenda: ['agenda'] as const,
  appointments: (range: InstantRange) => ['agenda', 'appointments', range.from, range.to] as const,
  appointment: (id: string) => ['agenda', 'appointment', id] as const,
  appointmentEvents: (id: string) => ['agenda', 'events', id] as const,
  /** Depende de citas y ventas: lo refrescan las acciones comerciales y la sincronización de ventas. */
  pendingCharges: ['agenda', 'pending-charges'] as const,
  schedules: ['agenda', 'schedules'] as const,
  timeOff: ['agenda', 'time-off'] as const,
  reminders: ['agenda', 'reminders'] as const,
  reminderSettings: ['agenda', 'reminder-settings'] as const,
  commerce: ['commerce'] as const,
  stock: ['commerce', 'stock'] as const,
  sales: ['commerce', 'sales'] as const,
  sale: (id: string) => ['commerce', 'sales', 'detail', id] as const,
  appointmentSale: (id: string) => ['commerce', 'sales', 'by-appointment', id] as const,
  reports: ['commerce', 'reports'] as const,
}

export function useSettings() {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.settings, queryFn: () => g.settings.get() })
}

export function useUpdateSettings() {
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: ClinicSettingsInput) => g.settings.update(input),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.settings, data)
      toast.success('Datos de la clínica guardados')
    },
    onError: (error) => toast.error('No se guardaron los cambios', toAppError(error).message),
  })
}

export const useBranches = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.branches, queryFn: () => g.branches.list() })
}
export const useWarehouses = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.warehouses, queryFn: () => g.warehouses.list() })
}
export const usePaymentMethods = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.paymentMethods, queryFn: () => g.paymentMethods.list() })
}
export const useStaff = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.staff, queryFn: () => g.catalog.staff() })
}
export const useServices = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.services, queryFn: () => g.catalog.services() })
}
export const useItems = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.items, queryFn: () => g.catalog.items() })
}
export const useUnits = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.units, queryFn: () => g.catalog.units(), staleTime: 5 * 60_000 })
}
export const useCompensation = (staffId: string | null) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.compensation(staffId ?? '—'),
    queryFn: () => g.catalog.compensation(staffId!),
    enabled: staffId !== null,
  })
}
export const useCommissionRules = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.commissionRules, queryFn: () => g.catalog.commissionRules() })
}
export const useReviewFlags = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.reviewFlags, queryFn: () => g.catalog.reviewFlags() })
}

/**
 * Acción de catálogo con aviso de guardado e invalidación. Varias escrituras (p. ej. datos + precio)
 * se agrupan en una sola acción para un único aviso.
 */
export function useCatalogAction<V>(
  action: (g: ReturnType<typeof useGateway>, vars: V) => Promise<unknown>,
  options: { success: string; error?: string; invalidate: QueryKey[] },
) {
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: (vars: V) => action(g, vars),
    onSuccess: async () => {
      toast.success(options.success)
      await Promise.all(options.invalidate.map((queryKey) => qc.invalidateQueries({ queryKey })))
    },
    onError: (error) => toast.error(options.error ?? 'No se guardaron los cambios', toAppError(error).message),
  })
}

export const useServiceCategories = () => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.serviceCategories,
    queryFn: () => g.catalog.serviceCategories(),
    staleTime: 5 * 60_000,
  })
}
export const useVersions = (target: VersionedTarget, id: string | null) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.versions(target, id ?? '—'),
    queryFn: () => g.catalog.versions(target, id!),
    enabled: id !== null,
  })
}
export const usePatients = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.patients, queryFn: () => g.patients.list() })
}
/** Búsqueda paginada de pacientes en el servidor (conserva la página anterior mientras carga). */
export const usePatientSearch = (search: PatientSearch) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.patients, 'search', search] as const,
    queryFn: () => g.patients.search(search),
    placeholderData: keepPreviousData,
  })
}
export const usePatientCounts = () => {
  const g = useGateway()
  return useQuery({ queryKey: [...queryKeys.patients, 'counts'] as const, queryFn: () => g.patients.counts() })
}
export const usePatient = (id: string) => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.patient(id), queryFn: () => g.patients.get(id) })
}
export const usePatientAppointments = (id: string) => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.patientAppointments(id), queryFn: () => g.patients.appointments(id) })
}
export const usePatientNotes = (id: string, enabled: boolean) => {
  const g = useGateway()
  return useQuery({ queryKey: ['patients', id, 'notes'] as const, queryFn: () => g.patients.notes(id), enabled })
}
export const useAppointments = (range: InstantRange) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.appointments(range),
    queryFn: () => g.agenda.appointments(range),
    placeholderData: (previous) => previous,
  })
}
export const useAppointment = (id: string | null) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.appointment(id ?? '—'),
    queryFn: () => g.agenda.appointment(id!),
    enabled: id !== null,
    retry: false,
  })
}
/** Pendientes de cobro de días anteriores (consulta acotada: ver `PENDING_LOOKBACK_DAYS`). */
export const usePendingCharges = (query: PendingChargesQuery) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.pendingCharges, query.from, query.before, query.limit] as const,
    queryFn: () => g.agenda.pendingCharges(query),
  })
}
export const useAppointmentEvents = (id: string | null) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.appointmentEvents(id ?? '—'),
    queryFn: () => g.agenda.events(id!),
    enabled: id !== null,
  })
}
export const useSchedules = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.schedules, queryFn: () => g.agenda.schedules() })
}
export const useTimeOff = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.timeOff, queryFn: () => g.agenda.timeOff() })
}
export const useReminders = (range: InstantRange) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.reminders, range.from, range.to],
    queryFn: () => g.agenda.reminders(range),
    refetchInterval: 60_000,
  })
}
export const useReminderSettings = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.reminderSettings, queryFn: () => g.agenda.reminderSettings() })
}

export const useImportRuns = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.importRuns, queryFn: () => g.catalog.importRuns() })
}

/** Mutaciones de alta, edición y baja con invalidación y avisos de guardado. */
export function useCrudMutations<T, I>(
  key: QueryKey,
  pick: (g: ReturnType<typeof useGateway>) => CrudRepository<T, I>,
  noun: { singular: string; femenine?: boolean },
) {
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const repo = pick(g)
  const done = (verb: string) => `${capitalize(noun.singular)} ${verb}${noun.femenine ? 'a' : 'o'}`
  const invalidate = () => qc.invalidateQueries({ queryKey: key })

  const create = useMutation({
    mutationFn: (input: I) => repo.create(input),
    onSuccess: () => {
      toast.success(done('cread'))
      return invalidate()
    },
    onError: (error) => toast.error('No se guardó', toAppError(error).message),
  })
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<I> }) => repo.update(id, input),
    onSuccess: () => {
      toast.success(done('actualizad'))
      return invalidate()
    },
    onError: (error) => toast.error('No se guardaron los cambios', toAppError(error).message),
  })
  const remove = useMutation({
    mutationFn: (id: string) => repo.remove(id),
    onSuccess: () => {
      toast.success(done('eliminad'))
      return invalidate()
    },
    onError: (error) => toast.error('No se eliminó', toAppError(error).message),
  })
  return { create, update, remove }
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// ── Fase 3: inventario, ventas y reportes ───────────────────────────────────

export const useStock = () => {
  const g = useGateway()
  return useQuery({ queryKey: queryKeys.stock, queryFn: () => g.commerce.stock() })
}

export const useSales = (query: SalesQuery, enabled = true) => {
  const g = useGateway()
  return useQuery({
    enabled,
    queryKey: [...queryKeys.sales, 'list', query] as const,
    queryFn: () => g.commerce.sales(query),
    placeholderData: keepPreviousData,
  })
}

/** Venta confirmada de la cita (null si no tiene). */
export const useAppointmentSaleId = (appointmentId: string | null) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.appointmentSale(appointmentId ?? '—'),
    queryFn: () => g.commerce.appointmentSaleId(appointmentId!),
    enabled: appointmentId !== null,
  })
}

export const useSale = (id: string | null) => {
  const g = useGateway()
  return useQuery({
    queryKey: queryKeys.sale(id ?? '-'),
    queryFn: () => g.commerce.sale(id!),
    enabled: Boolean(id),
  })
}

export const useMovements = (query: {
  from: string
  to: string
  warehouseId?: string | null
  itemId?: string | null
}) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.reports, 'movements', query] as const,
    queryFn: () => g.commerce.movements(query),
    placeholderData: keepPreviousData,
  })
}

export const useKardex = (query: { itemId: string | null; from: string; to: string; warehouseId?: string | null }) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.reports, 'kardex', query] as const,
    queryFn: () => g.commerce.kardex({ ...query, itemId: query.itemId! }),
    enabled: Boolean(query.itemId),
    placeholderData: keepPreviousData,
  })
}

export const useSalesReport = (query: { from: string; to: string; branchId?: string | null }) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.reports, 'sales', query] as const,
    queryFn: () => g.commerce.salesReport(query),
    placeholderData: keepPreviousData,
  })
}

export const useRotation = (query: { from: string; to: string; branchId?: string | null }) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.reports, 'rotation', query] as const,
    queryFn: () => g.commerce.rotation(query),
    placeholderData: keepPreviousData,
  })
}

export const useCommissionEntries = (query: { from: string; to: string; staffId?: string | null }) => {
  const g = useGateway()
  return useQuery({
    queryKey: [...queryKeys.reports, 'commissions', query] as const,
    queryFn: () => g.commerce.commissions(query),
    placeholderData: keepPreviousData,
  })
}

/** Escrituras comerciales: al terminar, toda la información comercial derivada se actualiza. */
export function useCommerceAction<V, R>(action: (g: ReturnType<typeof useGateway>, vars: V) => Promise<R>) {
  const g = useGateway()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: V) => action(g, vars),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.commerce }),
        qc.invalidateQueries({ queryKey: queryKeys.agenda }),
        // Un rechazo por precio desactualizado debe traer la tarifa vigente.
        qc.invalidateQueries({ queryKey: queryKeys.items }),
        qc.invalidateQueries({ queryKey: queryKeys.services }),
      ]),
  })
}

// ─── Fases 4 y 5: bajo la clave «commerce» para que cualquier operación refresque caja, stock y ventas.
const ops = (...parts: unknown[]) => ['commerce', 'ops', ...parts] as const

export function useSuppliers() {
  const g = useGateway()
  return useQuery({ queryKey: ops('suppliers'), queryFn: () => g.operations.suppliers() })
}

export function useExpenses(query: { from: string; to: string }) {
  const g = useGateway()
  return useQuery({ queryKey: ops('expenses', query), queryFn: () => g.operations.expenses(query) })
}

export function useExpenseObligations() {
  const g = useGateway()
  return useQuery({ queryKey: ops('obligations'), queryFn: () => g.operations.expenseObligations() })
}

export function usePurchases(query: { from: string; to: string }) {
  const g = useGateway()
  return useQuery({ queryKey: ops('purchases', query), queryFn: () => g.operations.purchases(query) })
}

export function usePurchasesExpensesReport(query: { from: string; to: string; branchId?: string | null }) {
  const g = useGateway()
  return useQuery({ queryKey: ops('report', query), queryFn: () => g.operations.purchasesExpensesReport(query) })
}

export function useCashSessions() {
  const g = useGateway()
  return useQuery({ queryKey: ops('cash'), queryFn: () => g.operations.cashSessions() })
}

export function useCashSummary(sessionId: string | null) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('cash', 'summary', sessionId),
    queryFn: () => g.operations.cashSummary(sessionId!),
    enabled: Boolean(sessionId),
  })
}

export function useCashDetail(sessionId: string | null) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('cash', 'detail', sessionId),
    queryFn: () => g.operations.cashDetail(sessionId!),
    enabled: Boolean(sessionId),
  })
}

/** Alertas de caja pendientes: solo se consultan con permiso de autorización (`enabled`). */
export function useCashAlerts(enabled: boolean) {
  const g = useGateway()
  return useQuery({ queryKey: ops('cash', 'alerts'), queryFn: () => g.operations.cashAlerts(), enabled })
}

export function useAdvances() {
  const g = useGateway()
  return useQuery({ queryKey: ops('advances'), queryFn: () => g.operations.advances() })
}

export function usePayrollPreview(query: { periodStart: string; periodEnd: string } | null) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('payroll', 'preview', query),
    queryFn: () => g.operations.payrollPreview(query!),
    enabled: Boolean(query),
  })
}

export function useAttendanceSheet(query: { periodStart: string; periodEnd: string }) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('payroll', 'attendance', query),
    queryFn: () => g.operations.attendanceSheet(query),
  })
}

export function useManagementReport(query: { from: string; to: string }, enabled = true) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('report', 'management', query),
    queryFn: () => g.operations.managementReport(query),
    enabled,
  })
}

export function useProfitabilityReport(query: { from: string; to: string }, enabled = true) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('report', 'profitability', query),
    queryFn: () => g.operations.profitabilityReport(query),
    enabled,
  })
}

export function useItemCosts(itemId: string | null) {
  const g = useGateway()
  return useQuery({
    queryKey: ops('item-costs', itemId),
    queryFn: () => g.operations.itemCosts(itemId!),
    enabled: Boolean(itemId),
  })
}

/** Detalle de ventas comisionadas por comprobante (para la colilla impresa). */
export function usePayrollLinesCommissions(lineIds: string[]) {
  const g = useGateway()
  return useQueries({
    queries: lineIds.map((id) => ({
      queryKey: ops('payroll', 'line-commissions', id),
      queryFn: () => g.operations.payrollLineCommissions(id),
      staleTime: 60_000,
    })),
    combine: (results) => ({
      byLine: Object.fromEntries(lineIds.map((id, i) => [id, results[i]?.data])),
      isLoading: results.some((r) => r.isLoading),
    }),
  })
}

export function usePayrollRuns() {
  const g = useGateway()
  return useQuery({ queryKey: ops('payroll', 'runs'), queryFn: () => g.operations.payrollRuns() })
}

export function useAppUsers() {
  const g = useGateway()
  return useQuery({ queryKey: ['users'] as const, queryFn: () => g.users.list() })
}
