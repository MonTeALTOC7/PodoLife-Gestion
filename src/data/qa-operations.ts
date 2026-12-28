/**
 * Réplica en memoria (modo QA, datos ficticios) de las fases 4 y 5: compras, gastos, caja,
 * adelantos y planilla. Sigue las funciones SQL (mismas validaciones, numeración, idempotencia y
 * saldos). La fuente de verdad real es PostgreSQL. Simplificación: las ventas se asocian a la caja
 * por sucursal y hora (en la base de datos se ligan al confirmarse).
 */
import type { Branch, InventoryDocumentInput, ItemRow, PaymentMethod, StaffMember, Warehouse } from '@/types/domain'
import type { Permission } from '@/types/access'
import type {
  Advance,
  CashAlert,
  AttendanceSheetRow,
  AttendanceStatus,
  CashAuditEvent,
  CashMovementCategory,
  ManagementReport,
  CashCountAttempt,
  CashCountResult,
  CashFlowSource,
  CashSession,
  CashSessionDetail,
  CashSummary,
  Denomination,
  Expense,
  ExpenseObligation,
  ItemCostVersion,
  PayrollLineCommission,
  ProfitabilityReport,
  PayrollLine,
  PayrollPreviewRow,
  PayrollRun,
  Purchase,
  Supplier,
} from '@/types/operations'
import { WITHHOLDING_CATEGORY } from '@/types/operations'
import { AppError } from './errors'
import type { OperationsGateway } from './gateway'
import { clinicDateKey } from '@/lib/format'
import { stable, type QaCommission, type QaSale } from './qa-commerce'

interface QaExpense extends Omit<Expense, 'branchName' | 'paymentMethodName' | 'supplierName' | 'amount'> {
  amount: number
  sessionId: string | null
  voidSessionId: string | null
  fingerprint: string
  requestId: string
}
interface QaObligation extends Omit<ExpenseObligation, 'amount'> {
  amount: number
  supplierId: string | null
  expenseId: string | null
  voidReason: string | null
  requestId: string
  fingerprint: string
}
interface QaPurchasePayment {
  id: string
  entryType: 'pago' | 'reversa'
  paymentMethodId: string
  amount: number
  paidOn: string
  reference: string | null
  sessionId: string | null
  requestId: string | null
  createdAt: string
}
interface QaPurchase {
  id: string
  number: string
  supplierId: string
  branchId: string
  warehouseId: string
  businessDate: string
  invoiceRef: string | null
  notes: string | null
  total: number
  status: 'registrada' | 'anulada'
  voidReason: string | null
  lines: { lineNo: number; itemId: string; quantity: number; unitCost: number; lineTotal: number }[]
  payments: QaPurchasePayment[]
  requestId: string
  fingerprint: string
}
interface QaSession {
  id: string
  number: string
  branchId: string
  status: 'abierta' | 'cerrada'
  openedAt: string
  openingCash: number
  closedAt: string | null
  expectedCash: number | null
  countedCash: number | null
  notes: string | null
  summary: CashSummary | null
  openedBy?: string
  closedBy?: string | null
  closeKind?: 'normal' | 'excepcional' | null
  authorizedBy?: string | null
  authorizedAt?: string | null
  exceptionNote?: string | null
  finalDenominations?: Denomination[] | null
  selfAuthorized?: boolean
}
interface QaAttempt extends CashCountAttempt {
  sessionId: string
  requestId: string
  countedById?: string
}
interface QaAlert {
  sessionId: string
  kind: CashAlert['kind']
  amount: number
  status: CashAlert['status']
  detail: string | null
  createdAt: string
}
interface QaCashMovement {
  id: string
  sessionId: string
  kind: 'ingreso' | 'egreso'
  amount: number
  reason: string
  category?: CashMovementCategory | null
  requestId: string
  createdAt: string
}
interface QaAttendance {
  staffId: string
  date: string
  status: AttendanceStatus | null
  note: string | null
}
interface QaAdvance {
  id: string
  number: string
  staffId: string
  branchId: string
  businessDate: string
  amount: number
  paymentMethodId: string
  reference: string | null
  notes: string | null
  status: 'registrado' | 'anulado'
  voidReason: string | null
  sessionId: string | null
  voidSessionId: string | null
  requestId: string
  fingerprint: string
  createdAt: string
  voidedAt: string | null
}
interface QaPayrollLine extends Omit<PayrollLine, 'paid' | 'payments'> {
  voided: boolean
  advanceDeductions: { advanceId: string; amount: number }[]
  payments: {
    id: string
    paymentMethodId: string
    amount: number
    paidOn: string
    reference: string | null
    sessionId: string | null
    requestId: string
    createdAt: string
  }[]
}
interface QaRun extends Omit<PayrollRun, 'lines'> {
  requestId: string
  fingerprint: string
  lines: QaPayrollLine[]
}

export interface QaOperationsState {
  counters: Record<string, number>
  suppliers: Supplier[]
  expenses: QaExpense[]
  purchases: QaPurchase[]
  sessions: QaSession[]
  /** Conteos de caja, alertas y bitácora (réplica de cash_count_attempts, cash_alerts y cash_audit_log). */
  attempts?: QaAttempt[]
  alerts?: QaAlert[]
  audit?: (CashAuditEvent & { sessionId: string })[]
  movements: QaCashMovement[]
  advances: QaAdvance[]
  runs: QaRun[]
  /** Comisión liquidada → línea de planilla. */
  settled: Record<string, string>
  attendance?: QaAttendance[]
  obligations?: QaObligation[]
  /** Costos de referencia por producto (réplica de item_costs) y marca de fabricación propia. */
  itemCosts?: Record<string, ItemCostVersion[]>
  manufactured?: Record<string, boolean>
}

export function emptyOperations(): QaOperationsState {
  return {
    counters: {},
    suppliers: [],
    expenses: [],
    purchases: [],
    sessions: [],
    movements: [],
    advances: [],
    runs: [],
    settled: {},
    attendance: [],
  }
}

export interface OperationsHost {
  items: ItemRow[]
  staff: StaffMember[]
  branches: Branch[]
  warehouses: Warehouse[]
  paymentMethods: PaymentMethod[]
  salary: (
    staffId: string,
    on: string,
  ) => { monthly: number | null; divisor: number; payMode?: 'fijo' | 'salario_comision' | 'solo_comision' } | null
  ops: QaOperationsState
  commerce: {
    post(input: InventoryDocumentInput): string
    sales(): QaSale[]
    commissions(): QaCommission[]
    consumption(from: string, to: string): { quantity: number; unitCost: number | null }[]
    stock(): { itemId: string; quantity: number; avgUnitCost: number | null }[]
  }
  services: () => { id: string; name: string; categoryName: string | null }[]
  itemPrice: (itemId: string, on: string) => string | null
  schedules: () => { staffId: string; weekday: number }[]
  appointments: () => { id: string; status: string }[]
  /** Instantánea y restauración del estado comercial (inventario) para las transacciones. */
  snapshotCommerce(): () => void
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const money = (n: number) => round2(n).toFixed(2)
const fail = (message: string, kind: 'invalid' | 'conflict' = 'invalid'): never => {
  throw new AppError(kind, message)
}
const isMoney = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && round2(n) === n

export function createQaOperations(
  host: () => OperationsHost,
  io: {
    guard: () => Promise<void>
    persist: () => void
    today: () => string
    newId: () => string
    /** Usuario autenticado y comprobación de permisos (réplica de has_permission). */
    actor: () => { id: string; name: string }
    can: (permission: Permission) => boolean
    /** Identificadores de los administradores activos (réplica de `_independent_authorizers`). */
    admins: () => string[]
  },
): OperationsGateway & { guardFunds<T>(fn: () => T): T } {
  const o = () => host().ops
  const attempts = () => (o().attempts ??= [])
  const alerts = () => (o().alerts ??= [])
  const audit = () => (o().audit ??= [])
  const need = (permission: Permission) => {
    if (!io.can(permission)) throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
  }
  const log = (sessionId: string, event: string, detail: Record<string, unknown>) =>
    audit().push({ sessionId, event, at: new Date().toISOString(), actor: io.actor().name, detail })

  function tx<T>(fn: () => T): T {
    const snapshot = structuredClone(o())
    const restoreCommerce = host().snapshotCommerce()
    try {
      const result = guardFunds(fn)
      io.persist()
      return result
    } catch (error) {
      Object.assign(o(), snapshot)
      restoreCommerce()
      throw error
    }
  }
  /** Réplica de la guardia de fondos: ningún egreso deja el efectivo de una caja en negativo. */
  function guardFunds<T>(fn: () => T): T {
    const open = () => o().sessions.filter((s) => s.status === 'abierta')
    const before = new Map(open().map((s) => [s.id, Number(summary(s).expectedCash)]))
    const result = fn()
    for (const s of open()) {
      const was = before.get(s.id)
      const is = Number(summary(s).expectedCash)
      if (was !== undefined && is < was && is < 0) {
        fail(
          `No hay efectivo suficiente en la caja: disponible C$ ${money(was)}, se necesita C$ ${money(was - is)}. Déjelo pendiente o páguelo con otro medio.`,
        )
      }
    }
    return result
  }
  const attendance = () => (o().attendance ??= [])
  const currentAttendance = (staffId: string, from: string, to: string) => {
    const latest = new Map<string, QaAttendance>()
    for (const a of attendance()) if (a.staffId === staffId && a.date >= from && a.date <= to) latest.set(a.date, a)
    return [...latest.values()].filter((a) => a.status !== null).sort((a, b) => a.date.localeCompare(b.date))
  }
  const scheduledDates = (staff: StaffMember, from: string, to: string) => {
    const weekdays = new Set(
      host()
        .schedules()
        .filter((s) => s.staffId === staff.id)
        .map((s) => s.weekday),
    )
    const out: string[] = []
    for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10)
      if (staff.hireDate && day < staff.hireDate) continue
      if (weekdays.has(new Date(t).getUTCDay() || 7)) out.push(day)
    }
    return out
  }
  const attendanceCounts = (staff: StaffMember, from: string, to: string) => {
    const counts: PayrollPreviewRow['attendance'] = { scheduled: scheduledDates(staff, from, to).length }
    for (const a of currentAttendance(staff.id, from, to)) counts[a.status!] = (counts[a.status!] ?? 0) + 1
    return counts
  }
  function nextNumber(series: string, prefix: string) {
    const n = (o().counters[series] ?? 0) + 1
    o().counters[series] = n
    return `${prefix}-${String(n).padStart(6, '0')}`
  }
  const now = () => new Date().toISOString()
  const openSession = (branchId: string) => o().sessions.find((s) => s.branchId === branchId && s.status === 'abierta')
  const method = (id: string, reference?: string | null) => {
    const m = host().paymentMethods.find((x) => x.id === id && x.isActive)
    if (!m) fail('Seleccione un medio de pago activo.')
    if (m!.requiresReference && !(reference ?? '').trim()) fail(`«${m!.name}» requiere referencia.`)
    return m!
  }
  const methodName = (id: string | null) => host().paymentMethods.find((m) => m.id === id)?.name ?? 'Efectivo (manual)'
  const methodKind = (id: string | null) => host().paymentMethods.find((m) => m.id === id)?.kind ?? 'efectivo'
  /** El efectivo exige caja abierta; los demás medios se ligan a la caja si la hay. */
  const cashLink = (branchId: string, methodId: string) => {
    const session = openSession(branchId)?.id ?? null
    if (!session && methodKind(methodId) === 'efectivo') fail('La caja está cerrada: ábrala para registrar efectivo.')
    return session
  }
  const branch = (id: string) => {
    const b = host().branches.find((x) => x.id === id && x.isActive)
    if (!b) fail('Seleccione una sucursal activa.')
    return b!
  }
  const staffName = (id: string) => host().staff.find((s) => s.id === id)?.fullName ?? ''
  const notFuture = (date: string) => {
    if (date > io.today()) fail('La fecha no puede ser futura.')
  }
  const idempotent = <T extends { requestId: string; fingerprint: string; id: string }>(
    list: T[],
    requestId: string,
    fingerprint: string,
  ) => {
    const existing = list.find((x) => x.requestId === requestId)
    if (existing && existing.fingerprint !== fingerprint) {
      fail('El identificador ya se usó para otra operación con datos distintos.', 'conflict')
    }
    return existing?.id ?? null
  }

  // ─── Caja: flujos derivados de los registros (sin duplicarlos).
  function flows(session: QaSession) {
    const inWindow = (at: string | null) =>
      at !== null && at >= session.openedAt && (session.closedAt === null || at <= session.closedAt)
    const out: { source: CashFlowSource; methodId: string | null; amount: number }[] = []
    for (const s of host().commerce.sales()) {
      if (s.branchId !== session.branchId) continue
      for (const p of s.payments) {
        if (inWindow(s.soldAt)) out.push({ source: 'venta', methodId: p.paymentMethodId, amount: p.amount })
        if (s.status === 'anulada' && inWindow(s.voidedAt)) {
          out.push({ source: 'anulacion_venta', methodId: p.paymentMethodId, amount: -p.amount })
        }
      }
    }
    for (const e of o().expenses) {
      if (e.sessionId === session.id) out.push({ source: 'gasto', methodId: e.paymentMethodId, amount: -e.amount })
      if (e.voidSessionId === session.id) {
        out.push({ source: 'anulacion_gasto', methodId: e.paymentMethodId, amount: e.amount })
      }
    }
    for (const pu of o().purchases) {
      for (const p of pu.payments) {
        if (p.sessionId !== session.id) continue
        out.push({
          source: p.entryType === 'pago' ? 'pago_compra' : 'reversa_compra',
          methodId: p.paymentMethodId,
          amount: -p.amount,
        })
      }
    }
    for (const m of o().movements) {
      if (m.sessionId !== session.id) continue
      out.push({
        source: m.kind === 'ingreso' ? 'ingreso_manual' : 'egreso_manual',
        methodId: null,
        amount: m.kind === 'ingreso' ? m.amount : -m.amount,
      })
    }
    for (const a of o().advances) {
      if (a.sessionId === session.id) out.push({ source: 'adelanto', methodId: a.paymentMethodId, amount: -a.amount })
      if (a.voidSessionId === session.id) {
        out.push({ source: 'anulacion_adelanto', methodId: a.paymentMethodId, amount: a.amount })
      }
    }
    for (const run of o().runs) {
      for (const l of run.lines) {
        for (const p of l.payments) {
          if (p.sessionId === session.id) {
            out.push({ source: 'pago_planilla', methodId: p.paymentMethodId, amount: -p.amount })
          }
        }
      }
    }
    return out
  }
  function summary(session: QaSession): CashSummary {
    const f = flows(session).map((x) => ({ ...x, kind: methodKind(x.methodId), name: methodName(x.methodId) }))
    const cash = f.filter((x) => x.kind === 'efectivo')
    const byMethod = new Map<string, { kind: string; in: number; out: number }>()
    for (const x of f) {
      const m = byMethod.get(x.name) ?? { kind: x.kind, in: 0, out: 0 }
      if (x.amount > 0) m.in += x.amount
      else m.out -= x.amount
      byMethod.set(x.name, m)
    }
    const byKind = new Map<string, { in: number; out: number }>()
    for (const x of f) {
      const k = byKind.get(x.kind) ?? { in: 0, out: 0 }
      if (x.amount > 0) k.in += x.amount
      else k.out -= x.amount
      byKind.set(x.kind, k)
    }
    const kindOrder = ['efectivo', 'tarjeta', 'transferencia']
    const bySource = new Map<CashFlowSource, { count: number; amount: number }>()
    for (const x of f) {
      const s = bySource.get(x.source) ?? { count: 0, amount: 0 }
      s.count += 1
      s.amount += x.amount
      bySource.set(x.source, s)
    }
    const cashIn = cash.filter((x) => x.amount > 0).reduce((a, x) => a + x.amount, 0)
    const cashOut = -cash.filter((x) => x.amount < 0).reduce((a, x) => a + x.amount, 0)
    return {
      openingCash: money(session.openingCash),
      cashIn: money(cashIn),
      cashOut: money(cashOut),
      expectedCash: money(session.openingCash + cashIn - cashOut),
      byMethod: [...byMethod.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([method, m]) => ({ method, kind: m.kind, in: money(m.in), out: money(m.out), net: money(m.in - m.out) })),
      byKind: [...byKind.entries()]
        .sort(([a], [b]) => (kindOrder.indexOf(a) + 1 || 9) - (kindOrder.indexOf(b) + 1 || 9))
        .map(([kind, k]) => ({ kind, in: money(k.in), out: money(k.out), net: money(k.in - k.out) })),
      bySource: [...bySource.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([source, s]) => ({ source, count: s.count, amount: money(s.amount) })),
    }
  }

  // ─── Planilla.
  const advanceBalance = (a: QaAdvance) =>
    round2(
      a.amount -
        o()
          .runs.flatMap((r) => r.lines)
          .filter((l) => !l.voided)
          .flatMap((l) => l.advanceDeductions)
          .filter((d) => d.advanceId === a.id)
          .reduce((s, d) => s + d.amount, 0),
    )
  const unsettledCommissions = (staffId: string, until: string) =>
    host()
      .commerce.commissions()
      .filter((c) => c.staffId === staffId && !o().settled[c.id] && c.businessDate <= until)
  /** Desglose como en la base: del período por servicios / productos, y de períodos anteriores. */
  const commissionSplit = (staffId: string, start: string, end: string) => {
    const list = unsettledCommissions(staffId, end)
    const sumOf = (f: (c: (typeof list)[number]) => boolean) => round2(list.filter(f).reduce((a, c) => a + c.amount, 0))
    const services = sumOf((c) => c.businessDate >= start && c.appliesTo !== 'producto')
    const products = sumOf((c) => c.businessDate >= start && c.appliesTo === 'producto')
    const prior = sumOf((c) => c.businessDate < start)
    return { list, services, products, prior, total: round2(services + products + prior) }
  }
  const overlaps = (staffId: string, start: string, end: string) =>
    o().runs.some((r) =>
      r.lines.some((l) => l.staffId === staffId && !l.voided && l.periodStart <= end && l.periodEnd >= start),
    )
  function defaultDays(start: string, end: string, divisor: number, staff: StaffMember) {
    const [y, m] = start.split('-').map(Number) as [number, number]
    const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
    const hire = staff.hireDate ?? null
    const whole = !hire || hire <= start
    if (start.endsWith('-01') && end === monthEnd && whole) return divisor
    // Quincena natural (1–15 o 16–fin): la mitad del divisor.
    const half = (start.endsWith('-01') && end.endsWith('-15')) || (start.endsWith('-16') && end === monthEnd)
    if (half && start.slice(0, 7) === end.slice(0, 7) && whole) return round2(divisor / 2)
    const from = hire && hire > start ? hire : start
    const to = end
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
    return Math.max(0, Math.min(divisor, days))
  }

  function authorizationMode(sessionId: string): NonNullable<CashSessionDetail['authorizationMode']> {
    const counters = new Set(
      attempts()
        .filter((a) => a.sessionId === sessionId)
        .map((a) => a.countedById),
    )
    if (!counters.has(io.actor().id)) return 'independiente'
    return io.admins().length > 1 ? 'requiere_otro' : 'unico_administrador'
  }

  const gateway: OperationsGateway = {
    async suppliers() {
      await io.guard()
      return [...o().suppliers].sort((a, b) => a.name.localeCompare(b.name))
    },
    async saveSupplier(id, input) {
      await io.guard()
      return tx(() => {
        const nameValue = input.name.trim()
        if (!nameValue) fail('Escriba el nombre del proveedor.')
        if (o().suppliers.some((s) => s.id !== id && s.name.toLowerCase() === nameValue.toLowerCase())) {
          fail('Ya existe un proveedor con ese nombre.')
        }
        const data = {
          name: nameValue,
          phone: input.phone?.trim() || null,
          taxId: input.taxId?.trim() || null,
          notes: input.notes?.trim() || null,
          isActive: input.isActive ?? true,
        }
        if (id) {
          const s = o().suppliers.find((x) => x.id === id)
          if (!s) fail('No se encontró el proveedor.')
          Object.assign(s!, data)
          return id
        }
        const newIdValue = io.newId()
        o().suppliers.push({ id: newIdValue, ...data })
        return newIdValue
      })
    },

    async expenses({ from, to }) {
      await io.guard()
      return o()
        .expenses.filter((e) => e.businessDate >= from && e.businessDate <= to)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((e) => ({
          id: e.id,
          number: e.number,
          branchId: e.branchId,
          branchName: host().branches.find((b) => b.id === e.branchId)?.name ?? '',
          businessDate: e.businessDate,
          category: e.category,
          description: e.description,
          amount: money(e.amount),
          paymentMethodId: e.paymentMethodId,
          paymentMethodName: methodName(e.paymentMethodId),
          reference: e.reference,
          supplierId: e.supplierId,
          supplierName: o().suppliers.find((s) => s.id === e.supplierId)?.name ?? null,
          status: e.status,
          voidReason: e.voidReason,
          createdAt: e.createdAt,
        }))
    },
    async recordExpense(input) {
      await io.guard()
      return tx(() => {
        const fp = stable({ ...input, requestId: undefined })
        const existing = idempotent(o().expenses, input.requestId, fp)
        if (existing) return existing
        branch(input.branchId)
        const date = input.businessDate ?? io.today()
        notFuture(date)
        if (!input.category.trim()) fail('Indique la categoría del gasto.')
        if (!input.description.trim()) fail('Describa el gasto.')
        if (!isMoney(input.amount) || input.amount <= 0) fail('Indique un monto válido.')
        method(input.paymentMethodId, input.reference)
        const id = io.newId()
        o().expenses.push({
          id,
          number: nextNumber('gasto', 'G'),
          branchId: input.branchId,
          businessDate: date,
          category: input.category.trim(),
          description: input.description.trim(),
          amount: input.amount,
          paymentMethodId: input.paymentMethodId,
          reference: input.reference?.trim() || null,
          supplierId: input.supplierId ?? null,
          status: 'registrado',
          voidReason: null,
          createdAt: now(),
          sessionId: cashLink(input.branchId, input.paymentMethodId),
          voidSessionId: null,
          fingerprint: fp,
          requestId: input.requestId,
        })
        return id
      })
    },
    async voidExpense(id, reason) {
      await io.guard()
      tx(() => {
        const e = o().expenses.find((x) => x.id === id)
        if (!e) fail('No se encontró el gasto.')
        if (e!.status === 'anulado') return
        if (reason.trim().length < 5) fail('Indique el motivo de la anulación (mínimo 5 caracteres).')
        e!.status = 'anulado'
        e!.voidReason = reason.trim()
        e!.voidSessionId = e!.sessionId ? cashLink(e!.branchId, e!.paymentMethodId) : null
        for (const ob of obligations())
          if (ob.expenseId === e!.id) Object.assign(ob, { status: 'pendiente', expenseId: null })
      })
    },

    async expenseObligations() {
      await io.guard()
      need('finance.read')
      return obligations()
        .filter((x) => x.status === 'pendiente')
        .sort((a, b) => a.businessDate.localeCompare(b.businessDate))
        .map((x) => ({
          id: x.id,
          number: x.number,
          businessDate: x.businessDate,
          dueDate: x.dueDate,
          category: x.category,
          description: x.description,
          amount: money(x.amount),
          status: x.status,
        }))
    },
    async createExpenseObligation(input) {
      await io.guard()
      need('finance.write')
      return tx(() => {
        const fp = stable({ ...input, requestId: undefined })
        const existing = idempotent(obligations(), input.requestId, fp)
        if (existing) return existing
        const date = input.businessDate ?? io.today()
        notFuture(date)
        if (input.dueDate && input.dueDate < date) fail('El vencimiento no puede ser anterior a la fecha del gasto.')
        if (!input.category.trim() || !input.description.trim()) fail('Indique la categoría y describa el gasto.')
        if (!isMoney(input.amount) || input.amount <= 0) fail('Indique un monto válido.')
        const id = io.newId()
        obligations().push({
          id,
          number: nextNumber('obligacion', 'OB'),
          businessDate: date,
          dueDate: input.dueDate ?? null,
          category: input.category.trim(),
          description: input.description.trim(),
          amount: input.amount,
          status: 'pendiente',
          supplierId: input.supplierId ?? null,
          expenseId: null,
          voidReason: null,
          requestId: input.requestId,
          fingerprint: fp,
        })
        return id
      })
    },
    async payExpenseObligation(input) {
      await io.guard()
      const ob = obligations().find((x) => x.id === input.obligationId)
      if (!ob) fail('No se encontró la obligación.')
      const paid = o().expenses.find((e) => e.id === ob!.expenseId)
      if (paid && paid.requestId === input.requestId) return paid.id
      if (ob!.status !== 'pendiente') fail('La obligación ya no está pendiente.')
      const id = await gateway.recordExpense({
        requestId: input.requestId,
        branchId: input.branchId,
        businessDate: io.today(),
        category: ob!.category,
        description: `${ob!.description} (${ob!.number})`,
        amount: ob!.amount,
        paymentMethodId: input.paymentMethodId,
        reference: input.reference ?? null,
        supplierId: ob!.supplierId,
      })
      return tx(() => {
        const target = obligations().find((x) => x.id === input.obligationId)!
        Object.assign(target, { status: 'pagada', expenseId: id })
        return id
      })
    },
    async voidExpenseObligation(obligationId, reason) {
      await io.guard()
      need('finance.write')
      tx(() => {
        const ob = obligations().find((x) => x.id === obligationId)
        if (!ob) fail('No se encontró la obligación.')
        if (ob!.status === 'anulada') return
        if (ob!.status === 'pagada') fail('La obligación ya se pagó: anule primero el gasto.')
        if (reason.trim().length < 5) fail('Indique el motivo de la anulación (mínimo 5 caracteres).')
        Object.assign(ob!, { status: 'anulada', voidReason: reason.trim() })
      })
    },

    async purchases({ from, to }) {
      await io.guard()
      return o()
        .purchases.filter((p) => p.businessDate >= from && p.businessDate <= to)
        .reverse()
        .map((p): Purchase => {
          const paid = round2(p.payments.reduce((s, x) => s + x.amount, 0))
          return {
            id: p.id,
            number: p.number,
            supplierId: p.supplierId,
            supplierName: o().suppliers.find((s) => s.id === p.supplierId)?.name ?? '',
            branchId: p.branchId,
            warehouseId: p.warehouseId,
            warehouseName: host().warehouses.find((w) => w.id === p.warehouseId)?.name ?? '',
            businessDate: p.businessDate,
            invoiceRef: p.invoiceRef,
            notes: p.notes,
            total: money(p.total),
            paid: money(paid),
            balance: p.status === 'anulada' ? '0.00' : money(p.total - paid),
            status: p.status,
            voidReason: p.voidReason,
            lines: p.lines.map((l) => ({
              lineNo: l.lineNo,
              itemId: l.itemId,
              itemName: host().items.find((i) => i.id === l.itemId)?.name ?? '',
              quantity: String(l.quantity),
              unitCost: l.unitCost.toFixed(4),
              lineTotal: money(l.lineTotal),
            })),
            payments: p.payments.map((x) => ({
              id: x.id,
              entryType: x.entryType,
              paymentMethodName: methodName(x.paymentMethodId),
              amount: money(x.amount),
              paidOn: x.paidOn,
              reference: x.reference,
            })),
          }
        })
    },
    async recordPurchase(input) {
      await io.guard()
      return tx(() => {
        const fp = stable({ ...input, requestId: undefined })
        const existing = idempotent(o().purchases, input.requestId, fp)
        if (existing) return existing
        if (!o().suppliers.some((s) => s.id === input.supplierId && s.isActive)) fail('Seleccione un proveedor activo.')
        const wh = host().warehouses.find((w) => w.id === input.warehouseId && w.isActive)
        if (!wh) fail('Seleccione un almacén activo.')
        const date = input.businessDate ?? io.today()
        notFuture(date)
        if (input.lines.length === 0) fail('Agregue al menos un artículo.')
        input.lines.forEach((l, i) => {
          if (!(l.quantity > 0)) fail(`Línea ${i + 1}: la cantidad debe ser mayor que cero.`)
          if (!(l.unitCost >= 0)) fail(`Línea ${i + 1}: indique el costo unitario de compra.`)
        })
        const number = nextNumber('compra', 'C')
        host().commerce.post({
          requestId: `compra:${input.requestId}`,
          kind: 'entrada',
          warehouseId: wh!.id,
          reference: number,
          notes: `Compra ${number}`,
          lines: input.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost })),
        })
        const lines = input.lines.map((l, i) => ({
          lineNo: i + 1,
          itemId: l.itemId,
          quantity: l.quantity,
          unitCost: l.unitCost,
          lineTotal: round2(l.quantity * l.unitCost),
        }))
        const purchase: QaPurchase = {
          id: io.newId(),
          number,
          supplierId: input.supplierId,
          branchId: wh!.branchId,
          warehouseId: wh!.id,
          businessDate: date,
          invoiceRef: input.invoiceRef?.trim() || null,
          notes: input.notes?.trim() || null,
          total: round2(lines.reduce((s, l) => s + l.lineTotal, 0)),
          status: 'registrada',
          voidReason: null,
          lines,
          payments: [],
          requestId: input.requestId,
          fingerprint: fp,
        }
        o().purchases.push(purchase)
        input.payments.forEach((p, i) =>
          pay(purchase, `${input.requestId}:${i}`, p.paymentMethodId, p.amount, p.reference ?? null, date),
        )
        return purchase.id
      })
    },
    async payPurchase(input) {
      await io.guard()
      return tx(() => {
        const p = o().purchases.find((x) => x.id === input.purchaseId)
        if (!p) fail('No se encontró la compra.')
        const existing = p!.payments.find((x) => x.requestId === input.requestId)
        if (existing) return existing.id
        if (p!.status !== 'registrada') fail('La compra está anulada.')
        return pay(p!, input.requestId, input.paymentMethodId, input.amount, input.reference ?? null, io.today())
      })
    },
    async voidPurchase(id, reason) {
      await io.guard()
      tx(() => {
        const p = o().purchases.find((x) => x.id === id)
        if (!p) fail('No se encontró la compra.')
        if (p!.status === 'anulada') return
        if (reason.trim().length < 5) fail('Indique el motivo de la anulación (mínimo 5 caracteres).')
        host().commerce.post({
          requestId: `anula-compra:${p!.id}`,
          kind: 'devolucion_proveedor',
          warehouseId: p!.warehouseId,
          reason: `Anulación de la compra ${p!.number}: ${reason.trim()}`,
          reference: p!.number,
          lines: p!.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })),
        })
        for (const x of p!.payments.filter((y) => y.entryType === 'pago')) {
          p!.payments.push({
            id: io.newId(),
            entryType: 'reversa',
            paymentMethodId: x.paymentMethodId,
            amount: -x.amount,
            paidOn: io.today(),
            reference: x.reference,
            sessionId: x.sessionId ? cashLink(p!.branchId, x.paymentMethodId) : null,
            requestId: null,
            createdAt: now(),
          })
        }
        p!.status = 'anulada'
        p!.voidReason = reason.trim()
      })
    },
    async purchasesExpensesReport({ from, to, branchId }) {
      await io.guard()
      const inScope = (b: string) => !branchId || b === branchId
      const exps = o().expenses.filter(
        (e) => e.status === 'registrado' && e.businessDate >= from && e.businessDate <= to && inScope(e.branchId),
      )
      const purs = o().purchases.filter(
        (p) => p.status === 'registrada' && p.businessDate >= from && p.businessDate <= to && inScope(p.branchId),
      )
      const group = <T>(list: T[], key: (x: T) => string, amount: (x: T) => number) => {
        const m = new Map<string, { count: number; amount: number }>()
        for (const x of list) {
          const g = m.get(key(x)) ?? { count: 0, amount: 0 }
          g.count += 1
          g.amount += amount(x)
          m.set(key(x), g)
        }
        return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount)
      }
      return {
        expensesTotal: money(exps.reduce((s, e) => s + e.amount, 0)),
        expensesCount: exps.length,
        purchasesTotal: money(purs.reduce((s, p) => s + p.total, 0)),
        purchasesCount: purs.length,
        byCategory: group(
          exps,
          (e) => e.category,
          (e) => e.amount,
        ).map(([category, g]) => ({
          category,
          count: g.count,
          amount: money(g.amount),
        })),
        bySupplier: group(
          purs,
          (p) => o().suppliers.find((s) => s.id === p.supplierId)?.name ?? '',
          (p) => p.total,
        ).map(([supplier, g]) => ({ supplier, count: g.count, amount: money(g.amount) })),
        payables: o()
          .purchases.filter((p) => p.status === 'registrada' && inScope(p.branchId))
          .map((p) => ({ p, balance: round2(p.total - p.payments.reduce((s, x) => s + x.amount, 0)) }))
          .filter((x) => x.balance > 0)
          .map(({ p, balance }) => ({
            purchaseId: p.id,
            number: p.number,
            supplier: o().suppliers.find((s) => s.id === p.supplierId)?.name ?? '',
            date: p.businessDate,
            total: money(p.total),
            balance: money(balance),
          })),
      }
    },

    async cashSessions() {
      await io.guard()
      need('cash.read')
      return [...o().sessions].reverse().map(
        (s): CashSession => ({
          id: s.id,
          number: s.number,
          branchId: s.branchId,
          branchName: host().branches.find((b) => b.id === s.branchId)?.name ?? '',
          status: s.status,
          openedAt: s.openedAt,
          openingCash: money(s.openingCash),
          closedAt: s.closedAt,
          expectedCash: s.expectedCash === null ? null : money(s.expectedCash),
          countedCash: s.countedCash === null ? null : money(s.countedCash),
          difference: s.countedCash === null ? null : money(s.countedCash - s.expectedCash!),
          notes: s.notes,
          summary: s.summary,
          closeKind: s.closeKind ?? null,
        }),
      )
    },
    async cashSummary(sessionId) {
      await io.guard()
      need('cash.read')
      const s = o().sessions.find((x) => x.id === sessionId)
      if (!s) fail('No se encontró la caja.')
      return summary(s!)
    },
    async openCash({ branchId, openingCash, notes }) {
      await io.guard()
      need('cash.operate')
      return tx(() => {
        branch(branchId)
        if (!isMoney(openingCash) || openingCash < 0) fail('Indique el efectivo inicial (puede ser 0).')
        if (openSession(branchId)) fail('Ya hay una caja abierta.', 'conflict')
        const id = io.newId()
        o().sessions.push({
          id,
          number: nextNumber('caja', 'CJ'),
          branchId,
          status: 'abierta',
          openedAt: now(),
          openingCash,
          closedAt: null,
          expectedCash: null,
          countedCash: null,
          notes: notes?.trim() || null,
          summary: null,
          openedBy: io.actor().name,
        })
        log(id, 'apertura', { opening_cash: openingCash })
        return id
      })
    },
    async cashMovement(input) {
      await io.guard()
      need('cash.operate')
      return tx(() => {
        if (input.category === 'aporte_propietario' || input.category === 'retiro_propietario') need('cash.authorize')
        const existing = o().movements.find((m) => m.requestId === input.requestId)
        if (existing) {
          if (
            existing.sessionId !== input.sessionId ||
            existing.kind !== input.kind ||
            existing.amount !== input.amount
          )
            fail('El identificador ya se usó para otro movimiento.', 'conflict')
          return existing.id
        }
        const s = o().sessions.find((x) => x.id === input.sessionId)
        if (!s || s.status !== 'abierta') fail('La caja no está abierta.')
        if (!isMoney(input.amount) || input.amount <= 0) fail('Indique un monto válido.')
        if (input.reason.trim().length < 3) fail('Indique el motivo del movimiento.')
        const id = io.newId()
        o().movements.push({ ...input, id, reason: input.reason.trim(), createdAt: now() })
        return id
      })
    },
    async submitCashCount(input) {
      await io.guard()
      need('cash.operate')
      return tx((): CashCountResult => {
        const done = attempts().find((a) => a.requestId === input.requestId)
        const statusOf = (a: CashCountAttempt): CashCountResult['status'] =>
          Number(a.difference) === 0 ? 'cuadra' : a.justification ? 'pendiente_autorizacion' : 'reconteo_requerido'
        if (done) {
          return {
            attemptNo: done.attemptNo,
            expectedCash: done.expectedCash,
            countedCash: done.countedCash,
            difference: done.difference,
            status: statusOf(done),
          }
        }
        const s = o().sessions.find((x) => x.id === input.sessionId)
        if (!s) fail('No se encontró la caja.')
        if (s!.status !== 'abierta') fail('La caja ya está cerrada.')
        if (!isMoney(input.countedCash) || input.countedCash < 0) fail('Indique el efectivo contado.')
        if (input.denominations) {
          const total = round2(input.denominations.reduce((a, d) => a + d.value * d.qty, 0))
          if (total !== input.countedCash) {
            fail(`El conteo por denominaciones (${total}) no coincide con el efectivo contado (${input.countedCash}).`)
          }
        }
        const expected = Number(summary(s!).expectedCash)
        const diff = round2(input.countedCash - expected)
        const mine = attempts().filter((a) => a.sessionId === s!.id)
        const no = mine.length + 1
        const justification = input.justification?.trim() || null
        if (diff !== 0 && no >= 2 && (justification ?? '').length < 10) {
          fail('La diferencia persiste tras el reconteo: escriba la justificación (mínimo 10 caracteres).')
        }
        attempts().push({
          sessionId: s!.id,
          requestId: input.requestId,
          attemptNo: no,
          countedCash: money(input.countedCash),
          expectedCash: money(expected),
          difference: money(diff),
          denominations: input.denominations ?? null,
          justification: diff !== 0 ? justification : null,
          countedBy: io.actor().name,
          countedById: io.actor().id,
          countedAt: now(),
        })
        log(s!.id, 'conteo', {
          attempt_no: no,
          counted_cash: input.countedCash,
          expected_cash: expected,
          difference: diff,
        })
        const alert = alerts().find((a) => a.sessionId === s!.id)
        let status: CashCountResult['status']
        if (diff !== 0) {
          const kind = expected < 0 ? 'inconsistencia' : diff < 0 ? 'faltante' : 'sobrante'
          if (!alert) {
            alerts().push({
              sessionId: s!.id,
              kind,
              amount: diff,
              status: 'pendiente',
              detail: justification,
              createdAt: now(),
            })
            log(s!.id, 'alerta', { difference: diff })
          } else {
            Object.assign(alert, { kind, amount: diff, status: 'pendiente', detail: justification ?? alert.detail })
          }
          status = no === 1 ? 'reconteo_requerido' : 'pendiente_autorizacion'
        } else {
          if (alert && alert.status === 'pendiente') {
            alert.status = 'resuelta'
            log(s!.id, 'alerta_resuelta', { attempt_no: no })
          }
          status = 'cuadra'
        }
        return {
          attemptNo: no,
          expectedCash: money(expected),
          countedCash: money(input.countedCash),
          difference: money(diff),
          status,
        }
      })
    },
    async closeCash({ sessionId, notes }) {
      await io.guard()
      need('cash.operate')
      tx(() => {
        const s = o().sessions.find((x) => x.id === sessionId)
        if (!s) fail('No se encontró la caja.')
        if (s!.status === 'cerrada') return
        const last = attempts()
          .filter((a) => a.sessionId === s!.id)
          .at(-1)
        if (!last) fail('Cuente el efectivo antes de cerrar la caja.')
        const sum = summary(s!)
        if (Number(last!.difference) !== 0) {
          fail(
            `La caja tiene una diferencia de ${last!.difference}: no se puede cerrar de forma normal. Recuente y justifique; un administrador debe autorizar el cierre excepcional.`,
          )
        }
        if (last!.expectedCash !== sum.expectedCash)
          fail('Hubo movimientos después del último conteo: cuente de nuevo.')
        Object.assign(s!, {
          status: 'cerrada',
          closedAt: now(),
          closedBy: io.actor().name,
          expectedCash: Number(sum.expectedCash),
          countedCash: Number(last!.countedCash),
          summary: sum,
          closeKind: 'normal',
          finalDenominations: last!.denominations,
          notes: notes?.trim() || s!.notes,
        })
        log(s!.id, 'cierre', { counted_cash: last!.countedCash, expected_cash: sum.expectedCash })
      })
    },
    async authorizeCashException({ sessionId, note, singleAdmin }) {
      await io.guard()
      need('cash.authorize')
      tx(() => {
        const text = note.trim()
        if (text.length < 10) fail('Escriba el motivo de la autorización (mínimo 10 caracteres).')
        const s = o().sessions.find((x) => x.id === sessionId)
        if (!s) fail('No se encontró la caja.')
        if (s!.status === 'cerrada') fail('La caja ya está cerrada.')
        const last = attempts()
          .filter((a) => a.sessionId === s!.id)
          .at(-1)
        if (!last || Number(last.difference) === 0) fail('No hay una diferencia pendiente de autorización.')
        if (last!.attemptNo < 2 || (last!.justification ?? '').length < 10)
          fail('Falta el reconteo con su justificación.')
        const mode = authorizationMode(s!.id)
        if (mode === 'requiere_otro')
          fail(
            'Usted participó en el arqueo y hay otra persona que puede autorizar: debe hacerlo alguien que no haya contado.',
          )
        if (mode === 'unico_administrador' && (!singleAdmin || text.length < 30))
          fail(
            'No hay otro administrador: confirme el procedimiento excepcional y detalle el motivo (mínimo 30 caracteres).',
          )
        const sum = summary(s!)
        if (last!.expectedCash !== sum.expectedCash)
          fail('Hubo movimientos después del último conteo: cuente de nuevo.')
        Object.assign(s!, {
          status: 'cerrada',
          selfAuthorized: mode === 'unico_administrador',
          closedAt: now(),
          closedBy: last!.countedBy,
          expectedCash: Number(sum.expectedCash),
          countedCash: Number(last!.countedCash),
          summary: sum,
          closeKind: 'excepcional',
          authorizedBy: io.actor().name,
          authorizedAt: now(),
          exceptionNote: text,
          finalDenominations: last!.denominations,
          notes: [s!.notes, `Justificación: ${last!.justification}`].filter(Boolean).join('\n'),
        })
        const alert = alerts().find((a) => a.sessionId === s!.id)
        if (alert) Object.assign(alert, { status: 'autorizada', detail: `${alert.detail ?? ''} [autorizada: ${text}]` })
        log(s!.id, 'cierre_excepcional', {
          difference: round2(Number(last!.countedCash) - Number(sum.expectedCash)),
          justification: last!.justification,
          authorization: text,
        })
      })
    },
    async cashDetail(sessionId) {
      await io.guard()
      need('cash.read')
      const s = o().sessions.find((x) => x.id === sessionId)
      if (!s) fail('No se encontró la caja.')
      const admin = io.can('cash.authorize')
      const alert = alerts().find((a) => a.sessionId === sessionId)
      return {
        openedBy: s!.openedBy ?? null,
        closedBy: s!.closedBy ?? null,
        authorizedBy: s!.authorizedBy ?? null,
        authorizedAt: s!.authorizedAt ?? null,
        closeKind: s!.closeKind ?? null,
        exceptionNote: s!.exceptionNote ?? null,
        finalDenominations: s!.finalDenominations ?? null,
        selfAuthorized: s!.selfAuthorized === true,
        authorizationMode: s!.status === 'abierta' && admin ? authorizationMode(sessionId) : null,
        attempts: attempts()
          .filter((a) => a.sessionId === sessionId)
          .map(({ sessionId: _s, requestId: _r, countedById: _c, ...a }) => a),
        alert:
          admin && alert
            ? { kind: alert.kind, amount: money(alert.amount), status: alert.status, createdAt: alert.createdAt }
            : null,
        audit: admin
          ? audit()
              .filter((e) => e.sessionId === sessionId)
              .map(({ sessionId: _s, ...e }) => e)
          : null,
      } satisfies CashSessionDetail
    },
    async cashAlerts() {
      await io.guard()
      need('cash.authorize')
      return alerts()
        .filter((a) => a.status === 'pendiente')
        .map(
          (a): CashAlert => ({
            sessionId: a.sessionId,
            number: o().sessions.find((x) => x.id === a.sessionId)?.number ?? '',
            kind: a.kind,
            amount: money(a.amount),
            status: a.status,
            createdAt: a.createdAt,
            detail: a.detail,
          }),
        )
    },

    async advances() {
      await io.guard()
      return [...o().advances].reverse().map(
        (a): Advance => ({
          id: a.id,
          number: a.number,
          staffId: a.staffId,
          staffName: staffName(a.staffId),
          branchId: a.branchId,
          businessDate: a.businessDate,
          amount: money(a.amount),
          balance: a.status === 'anulado' ? '0.00' : money(advanceBalance(a)),
          paymentMethodName: methodName(a.paymentMethodId),
          reference: a.reference,
          notes: a.notes,
          status: a.status,
          voidReason: a.voidReason,
        }),
      )
    },
    async recordAdvance(input) {
      await io.guard()
      return tx(() => {
        const fp = stable({ ...input, requestId: undefined })
        const existing = idempotent(o().advances, input.requestId, fp)
        if (existing) return existing
        if (!host().staff.some((s) => s.id === input.staffId && s.isActive)) fail('Seleccione un empleado activo.')
        branch(input.branchId)
        if (!isMoney(input.amount) || input.amount <= 0) fail('Indique un monto válido.')
        method(input.paymentMethodId, input.reference)
        const id = io.newId()
        o().advances.push({
          id,
          number: nextNumber('adelanto', 'AD'),
          staffId: input.staffId,
          branchId: input.branchId,
          businessDate: io.today(),
          amount: input.amount,
          paymentMethodId: input.paymentMethodId,
          reference: input.reference?.trim() || null,
          notes: input.notes?.trim() || null,
          status: 'registrado',
          voidReason: null,
          sessionId: cashLink(input.branchId, input.paymentMethodId),
          voidSessionId: null,
          requestId: input.requestId,
          fingerprint: fp,
          createdAt: now(),
          voidedAt: null,
        })
        return id
      })
    },
    async voidAdvance(id, reason) {
      await io.guard()
      tx(() => {
        const a = o().advances.find((x) => x.id === id)
        if (!a) fail('No se encontró el adelanto.')
        if (a!.status === 'anulado') return
        if (reason.trim().length < 5) fail('Indique el motivo de la anulación (mínimo 5 caracteres).')
        if (advanceBalance(a!) !== a!.amount) fail('El adelanto ya se descontó en una planilla: no se puede anular.')
        Object.assign(a!, {
          status: 'anulado',
          voidReason: reason.trim(),
          voidedAt: now(),
          voidSessionId: a!.sessionId ? cashLink(a!.branchId, a!.paymentMethodId) : null,
        })
      })
    },

    async payrollPreview({ periodStart, periodEnd }) {
      await io.guard()
      return host()
        .staff.filter(
          (s) =>
            (!s.hireDate || s.hireDate <= periodEnd) &&
            (s.isActive ||
              unsettledCommissions(s.id, periodEnd).length > 0 ||
              o().advances.some((a) => a.staffId === s.id && a.status === 'registrado' && advanceBalance(a) > 0)),
        )
        .sort((a, b) => a.fullName.localeCompare(b.fullName))
        .map((s): PayrollPreviewRow => {
          const comp = host().salary(s.id, periodEnd)
          const days = comp ? defaultDays(periodStart, periodEnd, comp.divisor, s) : null
          const split = commissionSplit(s.id, periodStart, periodEnd)
          const payMode = comp ? (comp.payMode ?? 'salario_comision') : null
          return {
            staffId: s.id,
            staffName: s.fullName,
            roleTitle: s.roleTitle ?? null,
            monthlyBaseSalary: comp?.monthly === null || !comp ? null : money(comp.monthly),
            salaryDayDivisor: comp?.divisor ?? null,
            days: days === null ? null : String(days),
            ordinary:
              payMode === 'solo_comision'
                ? '0.00'
                : comp && comp.monthly !== null && days !== null
                  ? money((comp.monthly / comp.divisor) * days)
                  : null,
            payMode,
            commissions: money(split.total),
            commissionsServices: money(split.services),
            commissionsProducts: money(split.products),
            commissionsPrior: money(split.prior),
            advancesPending: money(
              o()
                .advances.filter((a) => a.staffId === s.id && a.status === 'registrado' && a.businessDate <= periodEnd)
                .reduce((sum, a) => sum + advanceBalance(a), 0),
            ),
            alreadyPaid: overlaps(s.id, periodStart, periodEnd),
            attendance: attendanceCounts(s, periodStart, periodEnd),
          }
        })
    },
    async approvePayroll(input) {
      await io.guard()
      return tx(() => {
        const fp = stable({ ...input, requestId: undefined })
        const existing = idempotent(o().runs, input.requestId, fp)
        if (existing) return existing
        const { periodStart: start, periodEnd: end } = input
        if (!start || !end || end < start || Date.parse(end) - Date.parse(start) > 92 * 86_400_000) {
          fail('Indique un período válido (máximo 3 meses).')
        }
        if (input.lines.length === 0) fail('Incluya al menos una persona.')
        const run: QaRun = {
          id: io.newId(),
          number: nextNumber('planilla', 'PL'),
          periodStart: start,
          periodEnd: end,
          frequency: input.frequency ?? null,
          status: 'aprobada',
          grossTotal: '0.00',
          deductionsTotal: '0.00',
          netTotal: '0.00',
          notes: input.notes?.trim() || null,
          approvedAt: now(),
          voidReason: null,
          requestId: input.requestId,
          fingerprint: fp,
          lines: [],
        }
        let gross = 0
        let ded = 0
        for (const l of input.lines) {
          const staff = host().staff.find((s) => s.id === l.staffId)
          if (!staff) fail('Empleado no encontrado.')
          const comp = host().salary(staff!.id, end)
          const payMode = comp?.payMode ?? 'salario_comision'
          if (!comp || (comp.monthly === null && payMode !== 'solo_comision')) {
            fail(`Registre el salario de ${staff!.fullName} (Personal) antes de aprobar la planilla.`)
          }
          if (!(l.days >= 0 && l.days <= comp!.divisor)) {
            fail(`Días de ${staff!.fullName} fuera de rango (0 a ${comp!.divisor}).`)
          }
          const extras = l.extras ?? 0
          const bonus = l.bonus ?? 0
          const other = l.otherDeductions ?? 0
          const inss = l.inss ?? 0
          const ir = l.ir ?? 0
          const adv = l.advanceDeduction ?? 0
          const loan = l.loan ?? 0
          if (loan > 0 && !l.loanNote?.trim()) {
            fail(`Revise los importes de ${staff!.fullName}: los préstamos requieren concepto.`)
          }
          if (bonus > 0 && !l.bonusNote?.trim()) {
            fail(`Revise los importes de ${staff!.fullName}: los bonos requieren concepto.`)
          }
          if (![extras, bonus, other, adv, inss, ir, loan].every((n) => isMoney(n) && n >= 0))
            fail(`Importes inválidos para ${staff!.fullName}.`)
          if ((extras > 0 && !l.extrasNote?.trim()) || (other > 0 && !l.otherDeductionsNote?.trim())) {
            fail(`Revise los importes de ${staff!.fullName}: los extras y otras deducciones requieren concepto.`)
          }
          if (overlaps(staff!.id, start, end) || run.lines.some((x) => x.staffId === staff!.id)) {
            fail(`${staff!.fullName} ya tiene una planilla aprobada que se solapa con este período.`, 'conflict')
          }
          const split = commissionSplit(staff!.id, start, end)
          const commissions = split.list
          const commissionsTotal = split.total
          const advances = o()
            .advances.filter((a) => a.staffId === staff!.id && a.status === 'registrado' && a.businessDate <= end)
            .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.createdAt.localeCompare(b.createdAt))
          const pending = round2(advances.reduce((s, a) => s + advanceBalance(a), 0))
          if (adv > pending) {
            fail(
              `El descuento de adelantos de ${staff!.fullName} (C$ ${money(adv)}) supera lo pendiente (C$ ${money(pending)}).`,
            )
          }
          const ordinary = payMode === 'solo_comision' ? 0 : round2((comp!.monthly! / comp!.divisor) * l.days)
          const lineGross = round2(ordinary + commissionsTotal + extras + bonus)
          const lineDed = round2(adv + loan + other + inss + ir)
          const net = round2(lineGross - lineDed)
          if (net < 0) fail(`El neto de ${staff!.fullName} sería negativo: reduzca las deducciones.`)
          const lineId = io.newId()
          let left = adv
          const deductions: QaPayrollLine['advanceDeductions'] = []
          for (const a of advances) {
            if (left <= 0) break
            const take = Math.min(left, advanceBalance(a))
            if (take > 0) {
              deductions.push({ advanceId: a.id, amount: round2(take) })
              left = round2(left - take)
            }
          }
          run.lines.push({
            id: lineId,
            slipNumber: nextNumber('comprobante_salarial', 'CS'),
            staffId: staff!.id,
            staffName: staff!.fullName,
            roleTitle: staff!.roleTitle ?? null,
            periodStart: start,
            periodEnd: end,
            monthlyBaseSalary: money(comp!.monthly ?? 0),
            salaryDayDivisor: comp!.divisor,
            days: String(l.days),
            ordinaryAmount: money(ordinary),
            payMode,
            commissionsAmount: money(commissionsTotal),
            commissionsServices: money(split.services),
            commissionsProducts: money(split.products),
            commissionsPrior: money(split.prior),
            extrasAmount: money(extras),
            extrasNote: l.extrasNote?.trim() || null,
            bonusAmount: money(bonus),
            bonusNote: l.bonusNote?.trim() || null,
            attendance: attendanceCounts(staff!, start, end),
            advancesAmount: money(adv),
            loanAmount: money(loan),
            loanNote: l.loanNote?.trim() || null,
            inssAmount: money(inss),
            irAmount: money(ir),
            otherDeductions: money(other),
            otherDeductionsNote: l.otherDeductionsNote?.trim() || null,
            grossAmount: money(lineGross),
            deductionsAmount: money(lineDed),
            netAmount: money(net),
            voided: false,
            advanceDeductions: deductions,
            payments: [],
          })
          for (const c of commissions) o().settled[c.id] = lineId
          gross += lineGross
          ded += lineDed
        }
        run.grossTotal = money(gross)
        run.deductionsTotal = money(ded)
        run.netTotal = money(gross - ded)
        o().runs.push(run)
        return run.id
      })
    },
    async voidPayroll(id, reason) {
      await io.guard()
      tx(() => {
        const run = o().runs.find((r) => r.id === id)
        if (!run) fail('No se encontró la planilla.')
        if (run!.status === 'anulada') return
        if (reason.trim().length < 5) fail('Indique el motivo de la anulación (mínimo 5 caracteres).')
        if (run!.lines.some((l) => l.payments.length > 0)) {
          fail('La planilla ya tiene pagos: no se puede anular. Corrija en la siguiente planilla.')
        }
        for (const l of run!.lines) {
          l.voided = true
          for (const [c, line] of Object.entries(o().settled)) if (line === l.id) delete o().settled[c]
        }
        run!.status = 'anulada'
        run!.voidReason = reason.trim()
      })
    },
    async payrollRuns() {
      await io.guard()
      return [...o().runs]
        .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.approvedAt.localeCompare(a.approvedAt))
        .map((r) => ({
          ...r,
          lines: r.lines.map(({ voided: _v, advanceDeductions: _d, payments, ...l }) => ({
            ...l,
            paid: money(payments.reduce((s, p) => s + p.amount, 0)),
            payments: payments.map((p) => ({
              id: p.id,
              paymentMethodName: methodName(p.paymentMethodId),
              amount: money(p.amount),
              paidOn: p.paidOn,
              reference: p.reference,
            })),
          })),
        }))
    },
    async attendanceSheet({ periodStart, periodEnd }) {
      await io.guard()
      return host()
        .staff.filter((s) => s.isActive && (!s.hireDate || s.hireDate <= periodEnd))
        .sort((a, b) => a.fullName.localeCompare(b.fullName))
        .map(
          (s): AttendanceSheetRow => ({
            staffId: s.id,
            staffName: s.fullName,
            scheduled: scheduledDates(s, periodStart, periodEnd),
            locked: o()
              .runs.flatMap((r) => r.lines)
              .filter(
                (l) => l.staffId === s.id && !l.voided && l.periodStart <= periodEnd && l.periodEnd >= periodStart,
              )
              .map((l) => ({ from: l.periodStart, to: l.periodEnd })),
            entries: currentAttendance(s.id, periodStart, periodEnd).map((a) => ({
              date: a.date,
              status: a.status!,
              note: a.note,
            })),
          }),
        )
    },
    async saveAttendance({ staffId, date, status, note }) {
      await io.guard()
      tx(() => {
        if (date > io.today()) fail('La asistencia se anota para hoy o fechas anteriores.')
        if (overlaps(staffId, date, date)) fail('Ese día pertenece a una planilla aprobada: no se modifica.')
        attendance().push({ staffId, date, status, note: note?.trim() || null })
      })
    },
    async payrollLineCommissions(lineId) {
      await io.guard()
      need('payroll.read')
      const line = o()
        .runs.flatMap((r) => r.lines)
        .find((l) => l.id === lineId)
      if (!line) return []
      const sales = host().commerce.sales()
      return host()
        .commerce.commissions()
        .filter((c) => o().settled[c.id] === lineId)
        .sort((a, b) => a.businessDate.localeCompare(b.businessDate))
        .map((c): PayrollLineCommission => {
          const sale = sales.find((s) => s.id === c.saleId)
          return {
            id: c.id,
            businessDate: c.businessDate,
            saleId: c.saleId,
            saleNumber: sale?.number ?? '—',
            description: sale?.lines.find((l) => l.lineNo === c.lineNo)?.description ?? null,
            appliesTo: c.appliesTo ?? 'servicio',
            entryType: c.entryType,
            ruleName: c.ruleName,
            rate: String(c.rate),
            baseAmount: money(c.baseAmount),
            amount: money(c.amount),
            priorPeriod: c.businessDate < line.periodStart,
          }
        })
    },
    async profitabilityReport({ from, to }) {
      await io.guard()
      need('finance.read')
      return profitability(from, to)
    },
    async itemCosts(itemId) {
      await io.guard()
      need('finance.read')
      return [...(o().itemCosts?.[itemId] ?? [])].sort((a, b) => b.validFrom.localeCompare(a.validFrom))
    },
    async saveItemCost(input) {
      await io.guard()
      need('finance.read')
      need('catalog.write')
      // Réplica de save_item_cost: costo y clasificación en una sola transacción.
      tx(() => {
        if (input.costKind !== 'fabricacion' && input.costKind !== 'adquisicion')
          fail('Indique si el costo es de fabricación o de adquisición.')
        if (!(isMoney(input.unitCost) && input.unitCost >= 0)) fail('Importes inválidos.')
        if (input.wholesalePrice != null && !(isMoney(input.wholesalePrice) && input.wholesalePrice >= 0))
          fail('Importes inválidos.')
        if (input.validFrom < io.today()) fail('Las vigencias se registran desde hoy o una fecha futura.')
        const list = ((o().itemCosts ??= {})[input.itemId] ??= [])
        if (list.some((v) => v.validFrom === input.validFrom && v.costKind === input.costKind))
          fail(
            `Ya hay un costo de ${input.costKind === 'fabricacion' ? 'fabricación' : 'adquisición'} con esa vigencia para este producto.`,
            'conflict',
          )
        list.push({
          id: io.newId(),
          validFrom: input.validFrom,
          costKind: input.costKind,
          unitCost: money(input.unitCost),
          wholesalePrice: input.wholesalePrice == null ? null : money(input.wholesalePrice),
          notes: input.notes?.trim() || null,
        })
        if (input.isManufactured != null) (o().manufactured ??= {})[input.itemId] = input.isManufactured
      })
    },
    async managementReport({ from, to }) {
      await io.guard()
      need('finance.read')
      return managementReport(from, to)
    },
    async payPayroll(input) {
      await io.guard()
      return tx(() => {
        const line = o()
          .runs.flatMap((r) => r.lines)
          .find((l) => l.id === input.lineId)
        if (!line) fail('No se encontró el comprobante.')
        const existing = line!.payments.find((p) => p.requestId === input.requestId)
        if (existing) {
          if (existing.amount !== input.amount || existing.paymentMethodId !== input.paymentMethodId)
            fail('El identificador ya se usó para otro pago.', 'conflict')
          return existing.id
        }
        if (line!.voided) fail('La planilla está anulada.')
        branch(input.branchId)
        method(input.paymentMethodId, input.reference)
        const balance = round2(Number(line!.netAmount) - line!.payments.reduce((s, p) => s + p.amount, 0))
        if (!isMoney(input.amount) || input.amount <= 0 || input.amount > balance) {
          fail(`El pago debe ser mayor que cero y no superar el saldo (C$ ${money(balance)}).`)
        }
        const id = io.newId()
        line!.payments.push({
          id,
          paymentMethodId: input.paymentMethodId,
          amount: input.amount,
          paidOn: io.today(),
          reference: input.reference?.trim() || null,
          sessionId: cashLink(input.branchId, input.paymentMethodId),
          requestId: input.requestId,
          createdAt: now(),
        })
        return id
      })
    },
  }
  return Object.assign(gateway, { guardFunds })

  /** Réplica de report_profitability. */
  function profitability(from: string, to: string): ProfitabilityReport {
    const h = host()
    const today = io.today()
    const sales = h.commerce
      .sales()
      .filter((s) => s.status === 'confirmada' && s.businessDate >= from && s.businessDate <= to)
    const ids = new Set(sales.map((s) => s.id))
    const commissions = h.commerce.commissions().filter((c) => ids.has(c.saleId))
    const commissionOf = (saleId: string, lineNo: number) =>
      commissions.filter((c) => c.saleId === saleId && c.lineNo === lineNo).reduce((a, c) => a + c.amount, 0)
    const stock = h.commerce.stock()
    // Réplica de current_item_cost: vigente por origen y, sin origen, el principal según la clasificación.
    const costOf = (itemId: string, kind?: 'fabricacion' | 'adquisicion') => {
      const main = o().manufactured?.[itemId] ? 'fabricacion' : 'adquisicion'
      return [...(o().itemCosts?.[itemId] ?? [])]
        .filter((v) => v.validFrom <= to && (!kind || v.costKind === kind))
        .sort(
          (a, b) => Number(b.costKind === main) - Number(a.costKind === main) || b.validFrom.localeCompare(a.validFrom),
        )[0]
    }
    const catalogRow = (item: ItemRow) => {
      const rc = costOf(item.id)
      const st = stock.filter((b) => b.itemId === item.id)
      const qty = st.reduce((a, b) => a + b.quantity, 0)
      const valued = st.filter((b) => b.avgUnitCost !== null && b.quantity > 0)
      const valuedQty = valued.reduce((a, b) => a + b.quantity, 0)
      return {
        itemId: item.id,
        sku: item.sku ?? null,
        name: item.name,
        isManufactured: Boolean(o().manufactured?.[item.id]),
        currentPrice: h.itemPrice(item.id, today),
        referenceCost: rc?.unitCost ?? null,
        referenceCostKind: rc?.costKind ?? null,
        wholesalePrice: rc?.wholesalePrice ?? null,
        manufacturingCost: costOf(item.id, 'fabricacion')?.unitCost ?? null,
        acquisitionCost: costOf(item.id, 'adquisicion')?.unitCost ?? null,
        stockQuantity: st.length ? String(qty) : null,
        stockAvgCost:
          valuedQty > 0 ? money(valued.reduce((a, b) => a + b.quantity * b.avgUnitCost!, 0) / valuedQty) : null,
      }
    }
    const products = new Map<
      string,
      { units: number; net: number; cost: number; noCost: number; netNoCost: number; comm: number }
    >()
    const services = new Map<string, { count: number; net: number; comm: number }>()
    for (const s of sales)
      for (const l of s.lines) {
        const comm = commissionOf(s.id, l.lineNo)
        if (l.kind === 'producto' && l.itemId) {
          const p = products.get(l.itemId) ?? { units: 0, net: 0, cost: 0, noCost: 0, netNoCost: 0, comm: 0 }
          p.units += l.quantity
          p.net += l.lineTotal
          if (l.costTotal === null) {
            p.noCost += 1
            p.netNoCost += l.lineTotal
          } else p.cost += l.costTotal
          p.comm += comm
          products.set(l.itemId, p)
        } else if (l.kind === 'servicio' && l.serviceId) {
          const v = services.get(l.serviceId) ?? { count: 0, net: 0, comm: 0 }
          v.count += l.quantity
          v.net += l.lineTotal
          v.comm += comm
          services.set(l.serviceId, v)
        }
      }
    // Resumen: mismo criterio que report_profitability (sin costo reconocido → ganancia nula).
    const m = managementReport(from, to).results
    const sum = (f: (p: { net: number; cost: number; noCost: number; netNoCost: number; comm: number }) => number) =>
      [...products.values()].reduce((a, p) => a + f(p), 0)
    const productsNet = round2(sum((p) => p.net))
    const servicesNet = round2([...services.values()].reduce((a, v) => a + v.net, 0))
    const productsCost = round2(sum((p) => p.cost))
    const linesWithoutCost = sum((p) => p.noCost)
    const netWithoutCost = round2(sum((p) => p.netNoCost))
    const suppliesCost = Number(m.suppliesCost)
    const suppliesWithoutCost = host()
      .commerce.consumption(from, to)
      .filter((x) => x.unitCost === null).length
    const salesNet = round2(productsNet + servicesNet)
    const inventoryCost = round2(productsCost + suppliesCost)
    const totalCommissions = round2(commissions.reduce((a, c) => a + c.amount, 0))
    const complete = linesWithoutCost === 0 && suppliesWithoutCost === 0
    const commercialMargin = round2(salesNet - inventoryCost)
    const contribution = round2(commercialMargin - totalCommissions)
    const finalResult = round2(contribution - Number(m.expenses) - Number(m.salaries))
    return {
      summary: {
        salesNet: money(salesNet),
        productsNet: money(productsNet),
        servicesNet: money(servicesNet),
        productsCost: money(productsCost),
        suppliesCost: money(suppliesCost),
        inventoryCost: money(inventoryCost),
        linesWithoutCost,
        netWithoutCost: money(netWithoutCost),
        suppliesWithoutCost,
        complete,
        commissions: money(totalCommissions),
        expenses: m.expenses,
        salaries: m.salaries,
        commercialMargin: complete ? money(commercialMargin) : null,
        contribution: complete ? money(contribution) : null,
        finalResult: complete ? money(finalResult) : null,
        knownMargin: money(salesNet - netWithoutCost - inventoryCost),
      },
      products: [...products.entries()]
        .map(([itemId, p]) => {
          const item = h.items.find((i) => i.id === itemId)!
          const cost = p.noCost > 0 && p.cost === 0 ? null : round2(p.cost)
          const margin = p.noCost > 0 || cost === null ? null : round2(p.net - cost)
          return {
            ...catalogRow(item),
            units: String(p.units),
            net: money(p.net),
            cost: cost === null ? null : money(cost),
            linesWithoutCost: p.noCost,
            netWithoutCost: money(p.netNoCost),
            margin: margin === null ? null : money(margin),
            commissions: money(p.comm),
            contribution: margin === null ? null : money(margin - p.comm),
          }
        })
        .sort((a, b) => Number(b.net) - Number(a.net)),
      services: [...services.entries()]
        .map(([serviceId, v]) => {
          const sv = h.services().find((x) => x.id === serviceId)
          return {
            serviceId,
            name: sv?.name ?? '—',
            category: sv?.categoryName ?? null,
            count: v.count,
            net: money(v.net),
            commissions: money(v.comm),
            contribution: money(v.net - v.comm),
          }
        })
        .sort((a, b) => Number(b.net) - Number(a.net)),
      catalog: h.items
        .filter((i) => i.kind === 'producto' && i.isActive)
        .map(catalogRow)
        .sort((a, b) => a.name.localeCompare(b.name)),
    }
  }

  function managementReport(from: string, to: string): ManagementReport {
    const within = (at: string | null | undefined) => {
      if (!at) return false
      const day = at.length > 10 ? clinicDateKey(new Date(at)) : at
      return day >= from && day <= to
    }
    const flows = new Map<string, { concept: string; method: string; kind: string; amount: number }>()
    const add = (concept: string, methodId: string | null, amount: number) => {
      const key = `${concept}|${methodName(methodId)}`
      const row = flows.get(key) ?? { concept, method: methodName(methodId), kind: methodKind(methodId), amount: 0 }
      row.amount = round2(row.amount + amount)
      flows.set(key, row)
    }
    const sales = host().commerce.sales()
    for (const s of sales) {
      for (const p of s.payments) {
        if (within(s.businessDate)) add('venta', p.paymentMethodId, p.amount)
        if (s.status === 'anulada' && within(s.voidedAt)) add('anulacion_venta', p.paymentMethodId, -p.amount)
      }
    }
    for (const e of o().expenses) {
      if (within(e.createdAt)) add('gasto', e.paymentMethodId, -e.amount)
      if (e.status === 'anulado' && within(e.businessDate)) add('anulacion_gasto', e.paymentMethodId, e.amount)
    }
    for (const pu of o().purchases) {
      for (const p of pu.payments) {
        if (within(p.paidOn))
          add(p.entryType === 'pago' ? 'pago_compra' : 'reversa_compra', p.paymentMethodId, -p.amount)
      }
    }
    for (const a of o().advances) {
      if (within(a.createdAt)) add('adelanto', a.paymentMethodId, -a.amount)
      if (a.status === 'anulado' && within(a.voidedAt)) add('anulacion_adelanto', a.paymentMethodId, a.amount)
    }
    const lines = o()
      .runs.flatMap((r) => r.lines)
      .filter((l) => !l.voided)
    for (const l of o().runs.flatMap((r) => r.lines)) {
      for (const p of l.payments) if (within(p.paidOn)) add('pago_planilla', p.paymentMethodId, -p.amount)
    }
    for (const m of o().movements) {
      if (within(m.createdAt))
        add(m.category ?? `${m.kind}_sin_clasificar`, null, m.kind === 'ingreso' ? m.amount : -m.amount)
    }
    const total = (values: number[]) => money(values.reduce((a, b) => a + b, 0))
    const sold = sales.filter((s) => s.status === 'confirmada' && within(s.businessDate))
    const products = sold.flatMap((s) => s.lines).filter((l) => l.kind === 'producto')
    const used = host().commerce.consumption(from, to)
    const wages = lines.filter((l) => within(l.periodEnd))
    return {
      flows: [...flows.values()]
        .sort((a, b) => a.concept.localeCompare(b.concept) || a.method.localeCompare(b.method))
        .map((f) => ({ ...f, amount: money(f.amount) })),
      results: {
        sales: total(sold.map((s) => s.total)),
        productCost: total(products.map((l) => l.costTotal ?? 0)),
        suppliesCost: total(used.map((m) => -m.quantity * (m.unitCost ?? 0))),
        expenses: total(
          o()
            .expenses.filter(
              (e) => e.status === 'registrado' && within(e.businessDate) && e.category !== WITHHOLDING_CATEGORY,
            )
            .map((e) => e.amount),
        ),
        salaries: total(
          wages.map((l) => Number(l.ordinaryAmount) + Number(l.extrasAmount) + Number(l.bonusAmount ?? 0)),
        ),
        commissions: total(
          host()
            .commerce.commissions()
            .filter((c) => within(c.businessDate))
            .map((c) => c.amount),
        ),
        purchases: total(
          o()
            .purchases.filter((p) => p.status === 'registrada' && within(p.businessDate))
            .map((p) => p.total),
        ),
        linesWithoutCost:
          products.filter((l) => l.costTotal === null).length + used.filter((m) => m.unitCost === null).length,
      },
      pending: {
        payables: total(
          o()
            .purchases.filter((p) => p.status === 'registrada')
            .map((p) => Math.max(0, p.total - p.payments.reduce((s, x) => s + x.amount, 0))),
        ),
        salaries: total(lines.map((l) => Number(l.netAmount) - l.payments.reduce((s, p) => s + p.amount, 0))),
        advances: total(
          o()
            .advances.filter((a) => a.status === 'registrado')
            .map(advanceBalance),
        ),
        commissions: total(
          host()
            .commerce.commissions()
            .filter((c) => !o().settled[c.id])
            .map((c) => c.amount),
        ),
        uncollectedVisits: host()
          .appointments()
          .filter(
            (a) =>
              a.status === 'finalizada' && !sales.some((s) => s.appointmentId === a.id && s.status === 'confirmada'),
          ).length,
        obligations: total(
          obligations()
            .filter((x) => x.status === 'pendiente')
            .map((x) => x.amount),
        ),
        withholdings: money(
          Math.max(
            0,
            lines.reduce((s, l) => s + Number(l.inssAmount ?? 0) + Number(l.irAmount ?? 0), 0) -
              o()
                .expenses.filter((e) => e.status === 'registrado' && e.category === WITHHOLDING_CATEGORY)
                .reduce((s, e) => s + e.amount, 0),
          ),
        ),
      },
    }
  }

  function obligations() {
    return (o().obligations ??= [])
  }

  function pay(
    p: QaPurchase,
    requestId: string,
    methodId: string,
    amount: number,
    reference: string | null,
    paidOn: string,
  ) {
    method(methodId, reference)
    if (!isMoney(amount) || amount <= 0) fail('Indique un monto de pago válido.')
    const balance = round2(p.total - p.payments.reduce((s, x) => s + x.amount, 0))
    if (amount > balance) fail(`El pago (C$ ${money(amount)}) supera el saldo pendiente (C$ ${money(balance)}).`)
    const id = io.newId()
    p.payments.push({
      id,
      entryType: 'pago',
      paymentMethodId: methodId,
      amount,
      paidOn,
      reference: reference?.trim() || null,
      sessionId: cashLink(p.branchId, methodId),
      requestId,
      createdAt: now(),
    })
    return id
  }
}
