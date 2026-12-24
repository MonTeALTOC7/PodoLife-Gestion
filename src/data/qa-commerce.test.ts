import { beforeEach, describe, expect, it } from 'vitest'
import { clinicDateKey } from '@/lib/format'
import type { SaleInput } from '@/types/domain'
import { createQaGateway } from './qa-gateway'

beforeEach(() => {
  sessionStorage.clear()
  // Escenario «multi»: cubre transferencias y almacenes especializados.
  window.history.replaceState(null, '', '/?qa=multi')
})

const today = clinicDateKey()

const sale = (over: Partial<SaleInput> = {}): SaleInput => ({
  requestId: crypto.randomUUID(),
  branchId: 'qa-b1',
  warehouseId: 'qa-w1',
  patientId: null,
  appointmentId: null,
  customerName: 'Cliente demo',
  notes: null,
  discountReason: null,
  lines: [
    { kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: 100, discount: 0 },
    { kind: 'producto', itemId: 'qa-i1', staffId: 'qa-s1', quantity: 2, unitPrice: 75, discount: 0 },
  ],
  payments: [{ paymentMethodId: 'qa-p1', amount: 250, tendered: 300 }],
  ...over,
})

const qtyOf = async (g: ReturnType<typeof createQaGateway>, itemId: string, warehouseId: string) =>
  (await g.commerce.stock()).find((r) => r.itemId === itemId && r.warehouseId === warehouseId)?.quantity

describe('ventas e inventario en modo QA (réplica de las reglas SQL)', () => {
  it('una venta descuenta inventario, congela precios, devenga comisión y se anula con contramovimientos', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    expect(await qtyOf(g, 'qa-i1', 'qa-w1')).toBe('12')
    const input = sale()
    const id = await g.commerce.confirmSale(input)
    // Reintento (doble clic o red): misma venta, sin duplicar
    expect(await g.commerce.confirmSale(input)).toBe(id)
    const s = await g.commerce.sale(id)
    expect(s).toMatchObject({ number: 'V-000001', total: '250.00', changeTotal: '50.00', status: 'confirmada' })
    expect(await qtyOf(g, 'qa-i1', 'qa-w1')).toBe('10')

    const report = await g.commerce.salesReport({ from: today, to: today })
    expect(report.summary).toMatchObject({ operations: 1, net: '250.00', productCost: '80.00' })
    const commissions = await g.commerce.commissions({ from: today, to: today })
    // Solo la regla de productos está activa (10 %); la de equipo, inactiva, no se aplica.
    expect(commissions.map((c) => [c.entryType, c.amount])).toEqual([['devengo', '15.00']])

    await expect(g.commerce.voidSale(id, 'no')).rejects.toMatchObject({ kind: 'invalid' })
    await g.commerce.voidSale(id, 'Error de digitación')
    await g.commerce.voidSale(id, 'Error de digitación')
    expect(await qtyOf(g, 'qa-i1', 'qa-w1')).toBe('12')
    const after = await g.commerce.commissions({ from: today, to: today })
    expect(after.reduce((a, c) => a + Number(c.amount), 0)).toBe(0)
    expect((await g.commerce.salesReport({ from: today, to: today })).summary).toMatchObject({
      operations: 0,
      voidedOperations: 1,
    })
    const kardex = await g.commerce.kardex({ itemId: 'qa-i1', from: today, to: today })
    expect(kardex.closing).toBe('12')
    expect(kardex.rows.map((r) => r.kind)).toEqual(['apertura', 'venta', 'anulacion_venta'])
  })

  it('rechaza existencia insuficiente sin dejar cambios parciales', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const bad = sale({
      lines: [
        { kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: 100, discount: 0 },
        { kind: 'producto', itemId: 'qa-i1', staffId: null, quantity: 13, unitPrice: 75, discount: 0 },
      ],
      payments: [{ paymentMethodId: 'qa-p1', amount: 1075 }],
    })
    await expect(g.commerce.confirmSale(bad)).rejects.toMatchObject({ kind: 'conflict' })
    expect(await qtyOf(g, 'qa-i1', 'qa-w1')).toBe('12')
    expect(await g.commerce.sales({ from: today, to: today, status: 'todas' })).toEqual([])
    // La siguiente venta conserva la numeración sin saltos
    const id = await g.commerce.confirmSale(sale())
    expect((await g.commerce.sale(id)).number).toBe('V-000001')
  })

  it('exige precio vigente, pagos completos y referencia de tarjeta', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const wrongPrice = sale({
      lines: [{ kind: 'producto', itemId: 'qa-i1', staffId: null, quantity: 1, unitPrice: 70, discount: 0 }],
      payments: [{ paymentMethodId: 'qa-p1', amount: 70 }],
    })
    await expect(g.commerce.confirmSale(wrongPrice)).rejects.toMatchObject({ kind: 'conflict' })
    await expect(
      g.commerce.confirmSale(sale({ payments: [{ paymentMethodId: 'qa-p1', amount: 200 }] })),
    ).rejects.toMatchObject({ kind: 'invalid' })
    await expect(
      g.commerce.confirmSale(sale({ payments: [{ paymentMethodId: 'qa-p2', amount: 250 }] })),
    ).rejects.toMatchObject({ kind: 'invalid' })
    const mixed = await g.commerce.confirmSale(
      sale({
        payments: [
          { paymentMethodId: 'qa-p1', amount: 100 },
          { paymentMethodId: 'qa-p2', amount: 150, reference: 'VOUCHER-1' },
        ],
      }),
    )
    const report = await g.commerce.salesReport({ from: today, to: today })
    expect(report.byPayment.map((p) => p.amount).sort()).toEqual(['100.00', '150.00'])
    expect((await g.commerce.sale(mixed)).payments).toHaveLength(2)
  })

  it('entradas con costo promedio, salidas, ajustes por conteo y transferencias', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    const post = (input: Parameters<typeof g.commerce.postInventory>[0]) => g.commerce.postInventory(input)
    await post({
      requestId: crypto.randomUUID(),
      kind: 'entrada',
      warehouseId: 'qa-w1',
      lines: [{ itemId: 'qa-i1', quantity: 8, unitCost: 50 }],
    })
    const row = (await g.commerce.stock()).find((r) => r.itemId === 'qa-i1' && r.warehouseId === 'qa-w1')!
    expect(row).toMatchObject({ quantity: '20', avgUnitCost: '44.0000', costStatus: 'valorado' })
    await expect(
      post({
        requestId: crypto.randomUUID(),
        kind: 'merma',
        subtype: 'danado',
        warehouseId: 'qa-w1',
        lines: [{ itemId: 'qa-i1', quantity: 1 }],
      }),
    ).rejects.toMatchObject({ kind: 'invalid' })
    await post({
      requestId: crypto.randomUUID(),
      kind: 'merma',
      subtype: 'danado',
      reason: 'Envase roto',
      warehouseId: 'qa-w1',
      lines: [{ itemId: 'qa-i1', quantity: 1 }],
    })
    await post({
      requestId: crypto.randomUUID(),
      kind: 'ajuste',
      subtype: 'conteo',
      reason: 'Conteo físico',
      warehouseId: 'qa-w1',
      lines: [{ itemId: 'qa-i1', counted: 18 }],
    })
    expect(await qtyOf(g, 'qa-i1', 'qa-w1')).toBe('18')
    // Un producto comercial no entra al almacén clínico
    await expect(
      post({
        requestId: crypto.randomUUID(),
        kind: 'transferencia',
        warehouseId: 'qa-w1',
        targetWarehouseId: 'qa-w2',
        lines: [{ itemId: 'qa-i1', quantity: 1 }],
      }),
    ).rejects.toMatchObject({ kind: 'invalid' })
    // Consumo de insumo con costo pendiente
    await post({
      requestId: crypto.randomUUID(),
      kind: 'consumo',
      warehouseId: 'qa-w2',
      lines: [{ itemId: 'qa-i3', quantity: 2 }],
    })
    expect(await qtyOf(g, 'qa-i3', 'qa-w2')).toBe('4')
    const moves = await g.commerce.movements({ from: today, to: today })
    expect(moves.filter((m) => m.kind === 'consumo')).toHaveLength(1)
  })
})
