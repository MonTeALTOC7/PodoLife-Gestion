/**
 * Control de fondos, asistencia, planilla y reporte gerencial contra la pila LOCAL de Supabase real
 * (las mismas llamadas RPC que hace la aplicación). Datos ficticios.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicDateKey } from '@/lib/format'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const tag = randomBytes(3).toString('hex')
const account = { email: 'fondos@local.podolife.test', password: `Prueba-${randomBytes(8).toString('hex')}1` }
let a: DataGateway
let branchId: string
let cash: string
let transfer: string
let staffId: string
let sessionId: string

beforeAll(async () => {
  await ensureAdmin('local', account)
  a = createSupabaseGateway({ url: URL_LOCAL, publishableKey: PUBLISHABLE })
  await a.auth.signIn(account.email, account.password)
  branchId = (
    await a.branches.create({
      code: `F${tag}`.toUpperCase(),
      name: `Sucursal fondos ${tag}`,
      address: null,
      phone: null,
      isActive: true,
    })
  ).id
  const method = async (kind: 'efectivo' | 'transferencia', code: string) =>
    (
      await a.paymentMethods.create({
        code: `${code}-${tag}`.toUpperCase(),
        name: `${code} ${tag}`,
        kind,
        requiresReference: false,
        sortOrder: 95,
        isActive: true,
      })
    ).id
  cash = await method('efectivo', 'EF')
  transfer = await method('transferencia', 'TR')
  staffId = await a.catalog.saveStaff(
    null,
    { fullName: `Persona Fondos ${tag}`, roleTitle: 'Apoyo', isTechnician: false, isActive: true },
    { compensation: { monthlyBaseSalary: 9000, salaryDayDivisor: 30, validFrom: clinicDateKey() } },
  )
  sessionId = await a.operations.openCash({ branchId, openingCash: 0 })
}, 60_000)

const expected = async () => Number((await a.operations.cashSummary(sessionId)).expectedCash)
const movement = (kind: 'ingreso' | 'egreso', amount: number, requestId: string = randomUUID()) =>
  a.operations.cashMovement({
    requestId,
    sessionId,
    kind,
    amount,
    reason: 'Prueba de fondos',
    category: kind === 'ingreso' ? 'aporte_propietario' : 'otro_egreso',
  })
const expense = (amount: number, paymentMethodId: string) =>
  a.operations.recordExpense({
    requestId: randomUUID(),
    branchId,
    businessDate: clinicDateKey(),
    category: 'Pruebas',
    description: 'Gasto ficticio',
    amount,
    paymentMethodId,
    reference: null,
  })

describe('fondos de caja', () => {
  it('no permite sacar efectivo que no hay, y sí pagar con otro origen', async () => {
    await expect(movement('egreso', 900)).rejects.toThrow(/No hay efectivo suficiente/)
    await expect(expense(900, cash)).rejects.toThrow(/No hay efectivo suficiente/)
    await expense(900, transfer)
    expect(await expected()).toBe(0)
  }, 60_000)

  it('dos retiros simultáneos no dejan la caja en negativo, y repetir la solicitud no duplica', async () => {
    const income = randomUUID()
    expect(await movement('ingreso', 100, income)).toBe(await movement('ingreso', 100, income))
    const both = await Promise.allSettled([movement('egreso', 70), movement('egreso', 70)])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await expected()).toBe(30)
  }, 60_000)
})

describe('asistencia, planilla y reporte', () => {
  it('asistencia, bono, pago parcial y conciliación con el reporte gerencial', async () => {
    const today = clinicDateKey()
    await a.operations.saveAttendance({ staffId, date: today, status: 'trabajado' })
    const sheet = await a.operations.attendanceSheet({ periodStart: today, periodEnd: today })
    expect(sheet.find((r) => r.staffId === staffId)!.entries).toEqual([
      { date: today, status: 'trabajado', note: null },
    ])
    const preview = await a.operations.payrollPreview({ periodStart: today, periodEnd: today })
    expect(preview.find((r) => r.staffId === staffId)!.attendance.trabajado).toBe(1)

    const runId = await a.operations.approvePayroll({
      requestId: randomUUID(),
      periodStart: today,
      periodEnd: today,
      frequency: 'personalizado',
      lines: [{ staffId, days: 1, bonus: 50, bonusNote: 'Bono ficticio' }],
    })
    const run = (await a.operations.payrollRuns()).find((r) => r.id === runId)!
    expect(run.frequency).toBe('personalizado')
    expect([Number(run.lines[0]!.bonusAmount), Number(run.lines[0]!.netAmount)]).toEqual([50, 350])
    await expect(a.operations.saveAttendance({ staffId, date: today, status: 'falta' })).rejects.toThrow(/planilla/)

    const lineId = run.lines[0]!.id
    const pay = (amount: number, paymentMethodId: string) =>
      a.operations.payPayroll({ requestId: randomUUID(), lineId, branchId, paymentMethodId, amount, reference: null })
    await expect(pay(100, cash)).rejects.toThrow(/No hay efectivo suficiente/)
    await expect(pay(400, transfer)).rejects.toThrow(/saldo/)
    await pay(30, cash)
    await pay(100, transfer)

    const report = await a.operations.managementReport({ from: today, to: today })
    const paid = report.flows.filter((f) => f.concept === 'pago_planilla' && f.method.endsWith(tag))
    expect(paid.map((f) => Number(f.amount)).sort((x, y) => x - y)).toEqual([-100, -30])
    expect(await expected()).toBe(0)
  }, 60_000)
})
