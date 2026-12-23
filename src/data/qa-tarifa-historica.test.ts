import { beforeEach, describe, expect, it } from 'vitest'
import { pendingChargesRange, tariffOn, uncharged } from '@/features/ventas/appointmentCharge'
import { clinicParts } from '@/lib/clinic-time'
import { addDays, clinicDateKey } from '@/lib/format'
import type { SaleInput } from '@/types/domain'
import { createQaGateway } from './qa-gateway'

/**
 * Cobro posterior cuando el precio del servicio cambió entre la atención y el cobro (réplica QA de
 * `confirm_sale`). Semilla demo: `qa-c1` es una atención finalizada de AYER sin venta; el servicio
 * `qa-sv1` cuesta 100.00 desde 2026-06-15.
 */
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

const today = clinicDateKey()

/** Regla ficticia: 10 % sobre servicios desde hoy (la semilla no trae una; las reglas no se fechan atrás). */
async function withServiceRule(g: ReturnType<typeof createQaGateway>) {
  await g.catalog.saveCommissionRule(null, {
    name: 'Servicios QA',
    appliesTo: 'servicio',
    rate: 0.1,
    serviceId: null,
    validFrom: today,
    notes: null,
    isActive: true,
  })
  return g
}

const charge = (appointmentId: string, price: number): SaleInput => ({
  requestId: crypto.randomUUID(),
  branchId: 'qa-b1',
  warehouseId: null,
  patientId: null,
  appointmentId,
  customerName: null,
  notes: null,
  discountReason: null,
  lines: [{ kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: price, discount: 0 }],
  payments: [{ paymentMethodId: 'qa-p1', amount: price, tendered: price }],
})

describe('tarifa histórica al cobrar una atención atrasada', () => {
  it('sugiere la tarifa del día de la atención aunque hoy rija otra', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    const appt = await g.agenda.appointment('qa-c1')
    const day = clinicParts(appt.startsAt).dateKey
    // Subida de precio vigente desde HOY: la atención de ayer conserva la tarifa anterior.
    await g.catalog.setServicePrice('qa-sv1', 150, today)
    const versions = await g.catalog.versions('service', 'qa-sv1')
    expect(tariffOn(versions, day)).toEqual({ kind: 'historica', date: day, validFrom: '2026-06-15', price: '100.00' })
    expect(tariffOn(versions, today)).toMatchObject({ kind: 'historica', price: '150.00' })
    expect((await g.catalog.services()).find((s) => s.id === 'qa-sv1')?.currentPrice).toBe('150.00')
  })

  it('cobra al precio histórico: venta y comisión en la fecha del cobro, ligadas a la atención', async () => {
    const g = await withServiceRule(createQaGateway({ assumeAdmin: true }))
    await g.catalog.setServicePrice('qa-sv1', 150, today)
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const appt = await g.agenda.appointment('qa-c1')
    const attentionDay = clinicParts(appt.startsAt).dateKey
    expect(attentionDay < today).toBe(true)

    const id = await g.commerce.confirmSale(charge('qa-c1', 100))
    const sale = await g.commerce.sale(id)
    expect(sale).toMatchObject({ appointmentId: 'qa-c1', businessDate: today, total: '100.00' })
    // Precio cobrado = tarifa de la atención; la de hoy queda como referencia en la línea.
    expect(sale.lines[0]).toMatchObject({ unitPrice: '100.00', catalogPrice: '150.00' })

    const entries = (await g.commerce.commissions({ from: attentionDay, to: today })).filter((e) => e.saleId === id)
    expect(entries.length).toBeGreaterThan(0)
    for (const e of entries) {
      // Reconocida el día del cobro (no el de la atención), sobre el precio realmente cobrado.
      expect(e).toMatchObject({ businessDate: today, attentionDate: attentionDay, baseAmount: '100.00' })
    }
    expect(await g.commerce.commissions({ from: attentionDay, to: attentionDay })).toEqual([])
  })

  it('el precio sigue siendo ajustable: se registra el importe autorizado', async () => {
    const g = await withServiceRule(createQaGateway({ assumeAdmin: true }))
    await g.catalog.setServicePrice('qa-sv1', 150, today)
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const id = await g.commerce.confirmSale(charge('qa-c1', 120))
    const sale = await g.commerce.sale(id)
    expect(sale.lines[0]).toMatchObject({ unitPrice: '120.00', catalogPrice: '150.00' })
    const [e] = (await g.commerce.commissions({ from: today, to: today })).filter((x) => x.saleId === id)
    expect(e).toMatchObject({ baseAmount: '120.00', amount: '12.00' })
  })

  it('una venta sin cita no lleva fecha de atención', async () => {
    const g = await withServiceRule(createQaGateway({ assumeAdmin: true }))
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const id = await g.commerce.confirmSale({ ...charge('qa-c1', 100), appointmentId: null, patientId: 'qa-pt1' })
    const rows = (await g.commerce.commissions({ from: today, to: today })).filter((x) => x.saleId === id)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.attentionDate === null)).toBe(true)
  })
})

describe('atenciones de más de 180 días', () => {
  /** Inserta en el estado QA guardado una atención finalizada de hace 400 días (fuera del Inicio). */
  async function withOldAttention() {
    createQaGateway({ assumeAdmin: true })
    const key = Object.keys(sessionStorage).find((k) => k.startsWith('podolife-qa-state'))!
    const state = JSON.parse(sessionStorage.getItem(key)!)
    const base = state.agenda.appointments.find((a: { id: string }) => a.id === 'qa-c1')
    const shift = (iso: string) => new Date(Date.parse(iso) - 399 * 86_400_000).toISOString()
    state.agenda.appointments.push({
      ...base,
      id: 'qa-old',
      startsAt: shift(base.startsAt),
      endsAt: shift(base.endsAt),
    })
    sessionStorage.setItem(key, JSON.stringify(state))
    window.history.replaceState(null, '', '/')
    return createQaGateway({ assumeAdmin: true })
  }

  it('no aparecen en el Inicio, pero el expediente las lista y se cobran a la tarifa de su fecha', async () => {
    const g = await withOldAttention()
    const old = await g.agenda.appointment('qa-old')
    const day = clinicParts(old.startsAt).dateKey
    expect(day < addDays(today, -180)).toBe(true)

    // Inicio: solo los últimos 180 días.
    const inicio = await g.agenda.pendingCharges(pendingChargesRange(today))
    expect(inicio.rows.map((a) => a.id)).not.toContain('qa-old')

    // Expediente: todas las citas y ventas del paciente, sin límite de antigüedad.
    const appointments = await g.patients.appointments(old.patientId)
    const sales = await g.commerce.sales({ from: '2000-01-01', to: today, patientId: old.patientId, status: 'todas' })
    expect(uncharged(appointments, sales).map((a) => a.id)).toEqual(['qa-old', 'qa-c1'])

    // La tarifa de esa fecha no existe (anterior al primer precio registrado): se advierte.
    const versions = await g.catalog.versions('service', 'qa-sv1')
    expect(tariffOn(versions, day)).toEqual({ kind: 'sin-historial', date: day })

    // Se cobra igual (precio revisado por la clínica) y deja de estar pendiente.
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const id = await g.commerce.confirmSale(charge('qa-old', 90))
    expect(await g.commerce.sale(id)).toMatchObject({ appointmentId: 'qa-old', businessDate: today })
    const after = await g.commerce.sales({ from: '2000-01-01', to: today, patientId: old.patientId, status: 'todas' })
    expect(uncharged(appointments, after).map((a) => a.id)).toEqual(['qa-c1'])
  })
})
