/**
 * Jornada completa de la clínica contra la pila LOCAL de Supabase, con las mismas llamadas que hace la
 * aplicación. La conciliación es independiente: los importes esperados se calculan a mano desde lo que
 * se registra, y la caja se recalcula además desde las tablas, sin usar los resúmenes del sistema.
 * Datos ficticios; crea su propia sucursal para no depender de otras pruebas.
 */
import { createClient } from '@supabase/supabase-js'
import { randomBytes, randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicDateKey } from '@/lib/format'
import type { ManagementReport } from '@/types/operations'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const tag = randomBytes(3).toString('hex').toUpperCase()
const account = { email: 'jornada@local.podolife.test', password: `Prueba-${randomBytes(8).toString('hex')}1` }
const today = clinicDateKey()
const db = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })

let a: DataGateway
let branchId: string
let warehouseId: string
let cash: string
let card: string
let transfer: string
let staffId: string
let serviceId: string
let itemId: string
let supplierId: string
let patientId: string
let sessionId: string
let before: ManagementReport

beforeAll(async () => {
  await ensureAdmin('local', account)
  a = createSupabaseGateway({ url: URL_LOCAL, publishableKey: PUBLISHABLE })
  await a.auth.signIn(account.email, account.password)
  const { error } = await db.auth.signInWithPassword(account)
  if (error) throw error

  branchId = (
    await a.branches.create({ code: `J${tag}`, name: `Clínica ${tag}`, address: null, phone: null, isActive: true })
  ).id
  warehouseId = (
    await a.warehouses.create({
      branchId,
      code: `J-${tag}`,
      name: `Almacén ${tag}`,
      purpose: 'general',
      isActive: true,
    })
  ).id
  const method = async (kind: 'efectivo' | 'tarjeta' | 'transferencia', code: string) =>
    (
      await a.paymentMethods.create({
        code: `J${code}-${tag}`,
        name: `J ${code} ${tag}`,
        kind,
        requiresReference: false,
        sortOrder: 96,
        isActive: true,
      })
    ).id
  cash = await method('efectivo', 'EF')
  card = await method('tarjeta', 'TJ')
  transfer = await method('transferencia', 'TR')
  staffId = await a.catalog.saveStaff(
    null,
    { fullName: `Técnico Jornada ${tag}`, roleTitle: 'Podólogo', isTechnician: true, isActive: true },
    { compensation: { monthlyBaseSalary: 9000, salaryDayDivisor: 30, validFrom: today } },
  )
  serviceId = await a.catalog.saveService(null, {
    name: `Servicio Jornada ${tag}`,
    durationMinutes: 30,
    isActive: true,
  })
  await a.catalog.setServiceStaff(serviceId, [staffId])
  await a.catalog.setServicePrice(serviceId, 600)
  itemId = await a.catalog.saveItem(null, {
    name: `Producto Jornada ${tag}`,
    sku: `J-${tag}`,
    kind: 'producto',
    unitCode: (await a.catalog.units())[0]!.code,
    minStock: 0,
    isActive: true,
  })
  await a.catalog.setItemPrice(itemId, 200)
  await a.commerce.postInventory({
    requestId: randomUUID(),
    kind: 'apertura',
    warehouseId,
    lines: [{ itemId, quantity: 10, unitCost: 100 }],
  })
  supplierId = await a.operations.saveSupplier(null, {
    name: `Proveedor ${tag}`,
    phone: null,
    taxId: null,
    notes: null,
    isActive: true,
  })
  patientId = await a.patients.save(null, {
    fullName: `Paciente Jornada ${tag}`,
    phone: null,
    phoneAlt: null,
    email: null,
    nationalId: null,
    birthDate: null,
    address: null,
    notes: null,
    whatsappConsent: false,
    isActive: true,
  })
  before = await a.operations.managementReport({ from: today, to: today })
}, 90_000)

const sum = (values: (number | string)[]) => Math.round(values.reduce<number>((t, v) => t + Number(v), 0) * 100) / 100

/** Filas de una tabla leídas directamente (RLS de administrador). */
async function rows(table: string, columns: string, filter: Record<string, string>) {
  let query = db.from(table).select(columns)
  for (const [column, value] of Object.entries(filter)) query = query.eq(column, value)
  const { data, error } = await query
  if (error) throw error
  return data as unknown as Record<string, number>[]
}

describe('jornada completa', () => {
  it('atención, ventas, compras, gastos, planilla y arqueo concilian al centavo', async () => {
    const op = a.operations
    sessionId = await op.openCash({ branchId, openingCash: 500 })

    // Atención: cita, finalizada y cobrada.
    const appointmentId = await a.agenda.schedule({
      patientId,
      serviceId,
      staffId,
      branchId,
      startsAt: new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString(),
      durationMinutes: null,
      channel: 'presencial',
      notes: null,
      force: true,
      requestId: randomUUID(),
    })
    let version = (await a.agenda.appointment(appointmentId)).version
    version = await a.agenda.setStatus(appointmentId, version, 'en_atencion', null)
    await a.agenda.setStatus(appointmentId, version, 'finalizada', null)

    const sale = (
      lines: Parameters<DataGateway['commerce']['confirmSale']>[0]['lines'],
      payments: Parameters<DataGateway['commerce']['confirmSale']>[0]['payments'],
      extra: { patientId?: string; appointmentId?: string; discountReason?: string } = {},
    ) =>
      a.commerce.confirmSale({
        requestId: randomUUID(),
        branchId,
        warehouseId,
        patientId: extra.patientId ?? null,
        appointmentId: extra.appointmentId ?? null,
        customerName: extra.patientId ? null : 'Mostrador',
        notes: null,
        discountReason: extra.discountReason ?? null,
        lines,
        payments,
      })
    await sale(
      [{ kind: 'servicio', serviceId, staffId, quantity: 1, unitPrice: 600, discount: 0 }],
      [{ paymentMethodId: cash, amount: 600 }],
      { patientId, appointmentId },
    )
    await sale(
      [{ kind: 'producto', itemId, staffId: null, quantity: 2, unitPrice: 200, discount: 20 }],
      [
        { paymentMethodId: card, amount: 200 },
        { paymentMethodId: cash, amount: 180, tendered: 200 },
      ],
      { discountReason: 'Descuento de prueba' },
    )
    const toVoid = await sale(
      [{ kind: 'producto', itemId, staffId: null, quantity: 1, unitPrice: 200, discount: 0 }],
      [{ paymentMethodId: transfer, amount: 200 }],
    )
    await a.commerce.voidSale(toVoid, 'Anulación de prueba')

    // Compra parcialmente al crédito y abono posterior.
    const purchaseId = await op.recordPurchase({
      requestId: randomUUID(),
      supplierId,
      warehouseId,
      lines: [{ itemId, quantity: 5, unitCost: 110 }],
      payments: [{ paymentMethodId: cash, amount: 150 }],
    })
    await op.payPurchase({ requestId: randomUUID(), purchaseId, paymentMethodId: transfer, amount: 100 })

    // Gasto pagado, gasto pendiente y gasto pendiente que se paga por transferencia.
    await op.recordExpense({
      requestId: randomUUID(),
      branchId,
      category: 'Limpieza',
      description: 'Gasto de la jornada',
      amount: 80,
      paymentMethodId: cash,
    })
    await op.createExpenseObligation({
      requestId: randomUUID(),
      category: 'Servicios',
      description: 'Recibo pendiente',
      amount: 250,
    })
    const paidLater = await op.createExpenseObligation({
      requestId: randomUUID(),
      category: 'Servicios',
      description: 'Recibo que se paga hoy',
      amount: 120,
    })
    await op.payExpenseObligation({
      requestId: randomUUID(),
      obligationId: paidLater,
      paymentMethodId: transfer,
      branchId,
    })

    const movement = (
      kind: 'ingreso' | 'egreso',
      amount: number,
      category: 'aporte_propietario' | 'retiro_propietario',
    ) => op.cashMovement({ requestId: randomUUID(), sessionId, kind, amount, category, reason: 'Movimiento de prueba' })
    await movement('ingreso', 1000, 'aporte_propietario')
    await movement('egreso', 300, 'retiro_propietario')

    // Personal: adelanto, asistencia, planilla con INSS e IR manuales y pago parcial.
    await op.recordAdvance({ requestId: randomUUID(), staffId, branchId, amount: 100, paymentMethodId: cash })
    await op.saveAttendance({ staffId, date: today, status: 'trabajado' })
    const runId = await op.approvePayroll({
      requestId: randomUUID(),
      periodStart: today,
      periodEnd: today,
      frequency: 'personalizado',
      lines: [{ staffId, days: 1, bonus: 50, bonusNote: 'Bono', advanceDeduction: 60, inss: 20, ir: 10 }],
    })
    const line = (await op.payrollRuns()).find((r) => r.id === runId)!.lines[0]!
    expect([Number(line.grossAmount), Number(line.netAmount)]).toEqual([350, 260])
    const pay = (amount: number, paymentMethodId: string) =>
      op.payPayroll({ requestId: randomUUID(), lineId: line.id, branchId, paymentMethodId, amount, reference: null })
    await pay(200, cash)
    await pay(50, transfer)

    // ── Caja ────────────────────────────────────────────────────────────────
    // 500 + 600 + 180 − 150 − 80 + 1000 − 300 − 100 − 200
    const expectedCash = 1450
    expect(Number((await op.cashSummary(sessionId)).expectedCash)).toBe(expectedCash)

    const paymentsIn = async (table: string, key: string) =>
      (await rows(table, 'amount', { [key]: cash })).map((r) => r.amount!)
    const fromTables = sum([
      500,
      ...(await paymentsIn('sale_payments', 'payment_method_id')),
      ...(await rows('purchase_payments', 'amount', { payment_method_id: cash })).map((r) => -r.amount!),
      ...(await rows('expenses', 'amount', { cash_session_id: sessionId, payment_method_id: cash })).map(
        (r) => -r.amount!,
      ),
      ...(await rows('cash_movements', 'amount', { session_id: sessionId, kind: 'ingreso' })).map((r) => r.amount!),
      ...(await rows('cash_movements', 'amount', { session_id: sessionId, kind: 'egreso' })).map((r) => -r.amount!),
      ...(await rows('payroll_advances', 'amount', { cash_session_id: sessionId, payment_method_id: cash })).map(
        (r) => -r.amount!,
      ),
      ...(await rows('payroll_payments', 'amount', { cash_session_id: sessionId, payment_method_id: cash })).map(
        (r) => -r.amount!,
      ),
    ])
    expect(fromTables).toBe(expectedCash)

    // ── Arqueo: un conteo con faltante, reconteo cuadrado y cierre ──────────
    const short = await op.submitCashCount({
      requestId: randomUUID(),
      sessionId,
      countedCash: 1440,
      justification: 'Primer conteo incompleto',
    })
    expect(Number(short.difference)).toBe(-10)
    await expect(op.closeCash({ sessionId })).rejects.toThrow()
    const square = await op.submitCashCount({ requestId: randomUUID(), sessionId, countedCash: expectedCash })
    expect(Number(square.difference)).toBe(0)
    await op.closeCash({ sessionId })
    const closed = (await op.cashSessions()).find((s) => s.id === sessionId)!
    expect([closed.status, Number(closed.expectedCash), Number(closed.difference)]).toEqual(['cerrada', 1450, 0])

    // ── Inventario: 10 − 2 − 1 + 1 (anulación) + 5 (compra) ─────────────────
    const stock = (await a.commerce.stock({ warehouseId })).find((r) => r.itemId === itemId)!
    expect(Number(stock.quantity)).toBe(13)
    expect(sum((await rows('inventory_movements', 'quantity', { item_id: itemId })).map((r) => r.quantity!))).toBe(13)
    expect(Number(stock.avgUnitCost)).toBeCloseTo((8 * 100 + 5 * 110) / 13, 3)

    // ── Reporte gerencial: solo lo de esta jornada (antes y después) ────────
    const after = await op.managementReport({ from: today, to: today })
    const delta = <T extends 'results' | 'pending'>(group: T) =>
      Object.fromEntries(
        Object.keys(after[group]).map((key) => {
          const read = (r: ManagementReport) => Number((r[group] as unknown as Record<string, string>)[key])
          return [key, sum([read(after), -read(before)])]
        }),
      )
    expect(delta('results')).toEqual({
      sales: 980, // 600 + 380; la anulada no cuenta
      productCost: 200,
      suppliesCost: 0,
      expenses: 200, // 80 + 120 (el pendiente todavía no es gasto pagado)
      salaries: 350,
      commissions: 0,
      purchases: 550,
      linesWithoutCost: 0,
    })
    expect(delta('pending')).toEqual({
      payables: 300, // 550 − 150 − 100
      salaries: 10, // 260 − 250
      advances: 40, // 100 − 60
      commissions: 0,
      uncollectedVisits: 0,
      obligations: 250,
      withholdings: 30,
    })

    const money = (r: ManagementReport) => {
      const byKind: Record<string, number> = {}
      for (const f of r.flows) byKind[f.kind] = sum([byKind[f.kind] ?? 0, f.amount])
      return byKind
    }
    const flow = (kind: string) => sum([money(after)[kind] ?? 0, -(money(before)[kind] ?? 0)])
    expect(flow('efectivo')).toBe(expectedCash - 500)
    expect(flow('tarjeta')).toBe(200)
    expect(flow('transferencia')).toBe(-270) // 200 − 200 − 100 − 120 − 50

    // ── Reporte de compras y gastos, y de ventas ────────────────────────────
    const sales = await a.commerce.salesReport({ from: today, to: today, branchId })
    expect([Number(sales.summary.net), sales.summary.operations, Number(sales.summary.voidedTotal)]).toEqual([
      980, 2, 200,
    ])
    const spending = await op.purchasesExpensesReport({ from: today, to: today, branchId })
    expect([Number(spending.purchasesTotal), Number(spending.expensesTotal)]).toEqual([550, 200])
    expect(sum(spending.payables.filter((p) => p.purchaseId === purchaseId).map((p) => p.balance))).toBe(300)
  }, 120_000)
})
