import { beforeEach, describe, expect, it } from 'vitest'
import { clinicDateKey } from '@/lib/format'
import type { SaleInput } from '@/types/domain'
import { createQaGateway } from './qa-gateway'

/**
 * Réplica QA de la actualización comercial (datos ficticios): comisión por línea según la regla
 * vigente de cada responsable, modalidad de pago, desglose y préstamo en planilla, detalle de la
 * colilla y rentabilidad con el costo real de inventario.
 */
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

const today = clinicDateKey()

const sale = (lines: SaleInput['lines'], total: number): SaleInput => ({
  requestId: crypto.randomUUID(),
  branchId: 'qa-b1',
  warehouseId: 'qa-w1',
  patientId: null,
  appointmentId: null,
  customerName: 'Cliente ficticio',
  notes: null,
  discountReason: null,
  lines,
  payments: [{ paymentMethodId: 'qa-p1', amount: total, tendered: total }],
})

async function setup() {
  const g = createQaGateway({ assumeAdmin: true })
  await g.catalog.setServicePrice('qa-sv1', 580, today)
  await g.catalog.setItemPrice('qa-i1', 250, today)
  const rule = (name: string, appliesTo: 'servicio' | 'producto', rate: number, staffId: string) =>
    g.catalog.saveCommissionRule(null, {
      name,
      appliesTo,
      rate,
      serviceId: null,
      staffId,
      validFrom: today,
      notes: null,
      isActive: true,
    })
  await rule('Servicios A', 'servicio', 0.15, 'qa-s1')
  await rule('Productos B', 'producto', 0.2, 'qa-s2')
  await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
  return g
}

describe('comisiones por línea y responsable', () => {
  it('580 × 15 % + 250 × 20 %: total 830 y comisión 137, cada una a su responsable', async () => {
    const g = await setup()
    const id = await g.commerce.confirmSale(
      sale(
        [
          { kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: 580, discount: 0 },
          { kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s2', quantity: 1, unitPrice: 250, discount: 0 },
        ],
        830,
      ),
    )
    expect((await g.commerce.sale(id)).total).toBe('830.00')
    const entries = await g.commerce.commissions({ from: today, to: today })
    expect(entries.map((e) => [e.staffId, e.appliesTo, e.amount]).sort()).toEqual([
      ['qa-s1', 'servicio', '87.00'],
      ['qa-s2', 'producto', '50.00'],
    ])
  })

  it('una excepción por producto prevalece sobre la regla general del empleado', async () => {
    const g = await setup()
    await g.catalog.saveCommissionRule(null, {
      name: 'Excepción producto',
      appliesTo: 'producto',
      rate: 0.3,
      serviceId: null,
      itemId: 'qa-i1',
      staffId: 'qa-s2',
      validFrom: today,
      notes: null,
      isActive: true,
    })
    await g.commerce.confirmSale(
      sale([{ kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s2', quantity: 1, unitPrice: 250, discount: 0 }], 250),
    )
    const [entry] = await g.commerce.commissions({ from: today, to: today })
    expect(entry).toMatchObject({ ruleName: 'Excepción producto', amount: '75.00' })
  })

  it('salario fijo: no devenga comisiones aunque exista una regla general', async () => {
    const g = await setup()
    await g.catalog.setCompensation('qa-s3', {
      monthlyBaseSalary: 900,
      salaryDayDivisor: 30,
      validFrom: today,
      payMode: 'fijo',
    })
    expect((await g.catalog.compensation('qa-s3'))?.payMode).toBe('fijo')
    await g.commerce.confirmSale(
      sale([{ kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s3', quantity: 1, unitPrice: 250, discount: 0 }], 250),
    )
    expect(await g.commerce.commissions({ from: today, to: today })).toEqual([])
  })
})

describe('planilla: desglose, préstamo, colilla y rentabilidad', () => {
  it('liquida con desglose por servicios/productos, préstamo con concepto y detalle por venta', async () => {
    const g = await setup()
    await g.commerce.confirmSale(
      sale(
        [
          { kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: 580, discount: 0 },
          { kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s2', quantity: 1, unitPrice: 250, discount: 0 },
        ],
        830,
      ),
    )
    const preview = await g.operations.payrollPreview({ periodStart: today, periodEnd: today })
    const a = preview.find((p) => p.staffId === 'qa-s1')!
    const b = preview.find((p) => p.staffId === 'qa-s2')!
    expect([a.commissionsServices, a.commissionsProducts, a.commissionsPrior, a.commissions]).toEqual([
      '87.00',
      '0.00',
      '0.00',
      '87.00',
    ])
    expect([b.commissionsServices, b.commissionsProducts]).toEqual(['0.00', '50.00'])

    const line = {
      staffId: 'qa-s1',
      days: 1,
      extras: 0,
      bonus: 0,
      otherDeductions: 0,
      advanceDeduction: 0,
      loan: 10,
    }
    const input = { periodStart: today, periodEnd: today, frequency: 'personalizado' as const }
    await expect(
      g.operations.approvePayroll({ ...input, requestId: crypto.randomUUID(), lines: [line] }),
    ).rejects.toMatchObject({ kind: 'invalid' })
    const runId = await g.operations.approvePayroll({
      ...input,
      requestId: crypto.randomUUID(),
      lines: [{ ...line, loanNote: 'Préstamo ficticio, cuota 1' }],
    })
    const run = (await g.operations.payrollRuns()).find((r) => r.id === runId)!
    const l = run.lines[0]!
    // 1000 / 30 × 1 = 33.33; bruto 33.33 + 87 = 120.33; deducciones 10 (préstamo); neto 110.33.
    expect([l.ordinaryAmount, l.commissionsServices, l.grossAmount, l.loanAmount, l.netAmount]).toEqual([
      '33.33',
      '87.00',
      '120.33',
      '10.00',
      '110.33',
    ])
    const detail = await g.operations.payrollLineCommissions(l.id)
    expect(detail.map((d) => [d.appliesTo, d.amount, d.priorPeriod])).toEqual([['servicio', '87.00', false]])
    // Lo liquidado no vuelve a aparecer.
    const again = await g.operations.payrollPreview({ periodStart: today, periodEnd: today })
    expect(again.find((p) => p.staffId === 'qa-s1')?.commissions).toBe('0.00')
  })

  it('solo comisión: sin salario ordinario', async () => {
    const g = await setup()
    await g.catalog.setCompensation('qa-s2', {
      monthlyBaseSalary: null,
      salaryDayDivisor: 30,
      validFrom: today,
      payMode: 'solo_comision',
    })
    await g.commerce.confirmSale(
      sale([{ kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s2', quantity: 1, unitPrice: 250, discount: 0 }], 250),
    )
    const row = (await g.operations.payrollPreview({ periodStart: today, periodEnd: today })).find(
      (p) => p.staffId === 'qa-s2',
    )!
    expect([row.payMode, row.ordinary, row.commissions]).toEqual(['solo_comision', '0.00', '50.00'])
  })

  it('rentabilidad con el costo real y costo de referencia con historial', async () => {
    const g = await setup()
    await g.commerce.confirmSale(
      sale([{ kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s2', quantity: 2, unitPrice: 250, discount: 0 }], 500),
    )
    await g.operations.saveItemCost({
      itemId: 'qa-i1',
      validFrom: today,
      costKind: 'fabricacion',
      unitCost: 44.18,
      wholesalePrice: 81.37,
    })
    await expect(
      g.operations.saveItemCost({ itemId: 'qa-i1', validFrom: today, costKind: 'fabricacion', unitCost: 50 }),
    ).rejects.toMatchObject({ kind: 'conflict' })
    const report = await g.operations.profitabilityReport({ from: today, to: today })
    const p = report.products.find((x) => x.itemId === 'qa-i1')!
    expect([p.units, p.net, p.commissions, p.referenceCost, p.wholesalePrice, p.isManufactured]).toEqual([
      '2',
      '500.00',
      '100.00',
      '44.18',
      '81.37',
      true,
    ])
    // El margen usa el costo real de inventario de la venta, no el de referencia.
    expect(Number(p.margin)).toBe(500 - Number(p.cost))
    expect(report.services).toEqual([])
  })
})
