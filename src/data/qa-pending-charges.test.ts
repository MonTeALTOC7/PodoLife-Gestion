import { beforeEach, describe, expect, it } from 'vitest'
import { pendingChargesRange } from '@/features/ventas/appointmentCharge'
import { addDays, clinicDateKey } from '@/lib/format'
import type { SaleInput } from '@/types/domain'
import { createQaGateway } from './qa-gateway'

/**
 * Cobro posterior de atenciones de días anteriores (réplica QA de las reglas de PostgreSQL).
 * Semilla demo: `qa-c1` es una atención FINALIZADA de ayer sin venta; `qa-c2` (no asistió) y
 * `qa-c3` (cancelada) son de ayer; `qa-c4` es de hoy.
 */
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

const today = clinicDateKey()
const range = () => pendingChargesRange(today)

const charge = (appointmentId: string, over: Partial<SaleInput> = {}): SaleInput => ({
  requestId: crypto.randomUUID(),
  branchId: 'qa-b1',
  warehouseId: null,
  patientId: null,
  appointmentId,
  customerName: null,
  notes: null,
  discountReason: null,
  lines: [{ kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: 100, discount: 0 }],
  payments: [{ paymentMethodId: 'qa-p1', amount: 100, tendered: 100 }],
  ...over,
})

describe('pendientes de cobro de días anteriores', () => {
  it('lista solo atenciones finalizadas anteriores a hoy y sin venta confirmada', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    const { rows, total } = await g.agenda.pendingCharges(range())
    expect(rows.map((a) => a.id)).toEqual(['qa-c1'])
    expect(total).toBe(1)
    // Ni la cancelada, ni la inasistencia, ni las de hoy aparecen.
    expect(rows.some((a) => ['qa-c2', 'qa-c3', 'qa-c4'].includes(a.id))).toBe(false)
  })

  it('respeta el límite de filas y entrega el total exacto', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    const limited = await g.agenda.pendingCharges({ ...range(), limit: 0 })
    expect(limited).toMatchObject({ rows: [], total: 1 })
    // Fuera del rango consultado no se lista nada.
    const old = await g.agenda.pendingCharges({ ...range(), before: range().from })
    expect(old.total).toBe(0)
  })

  it('cobro al día siguiente: venta con fecha del cobro, cita intacta y caja conciliada', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    const before = await g.agenda.appointment('qa-c1')
    expect(before.startsAt.slice(0, 10) <= addDays(today, -1)).toBe(true)
    const session = await g.operations.openCash({ branchId: 'qa-b1', openingCash: 500 })

    const id = await g.commerce.confirmSale(charge('qa-c1'))
    const sale = await g.commerce.sale(id)
    expect(sale).toMatchObject({ appointmentId: 'qa-c1', patientId: 'qa-pt1', businessDate: today, total: '100.00' })

    const after = await g.agenda.appointment('qa-c1')
    expect(after).toMatchObject({ startsAt: before.startsAt, status: 'finalizada', version: before.version })
    expect(await g.commerce.appointmentSaleId('qa-c1')).toBe(id)
    expect((await g.agenda.pendingCharges(range())).total).toBe(0)

    // La venta entra en la caja abierta HOY: 500 de fondo + 100 en efectivo.
    expect((await g.operations.cashSummary(session)).expectedCash).toBe('600.00')
    // Y en el reporte del día del cobro, no en el de la atención.
    expect((await g.commerce.salesReport({ from: today, to: today })).summary.operations).toBe(1)
    const yesterday = addDays(today, -1)
    expect((await g.commerce.salesReport({ from: yesterday, to: yesterday })).summary.operations).toBe(0)
  })

  it('no permite cobrar dos veces la misma atención; anulada, vuelve a quedar pendiente', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const input = charge('qa-c1')
    const id = await g.commerce.confirmSale(input)
    // Reintento idéntico (doble clic): la misma venta.
    expect(await g.commerce.confirmSale(input)).toBe(id)
    // Otro cobro de la misma cita: rechazado.
    await expect(g.commerce.confirmSale(charge('qa-c1'))).rejects.toMatchObject({ kind: 'conflict' })

    await g.commerce.voidSale(id, 'Cobro de prueba anulado')
    expect(await g.commerce.appointmentSaleId('qa-c1')).toBeNull()
    expect((await g.agenda.pendingCharges(range())).rows.map((a) => a.id)).toEqual(['qa-c1'])
  })

  it('rechaza el cobro de citas canceladas o sin asistencia de días anteriores', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    for (const id of ['qa-c2', 'qa-c3'])
      await expect(g.commerce.confirmSale(charge(id))).rejects.toMatchObject({ kind: 'invalid' })
  })
})
