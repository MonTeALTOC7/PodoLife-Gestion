import { describe, expect, it } from 'vitest'
import {
  buildSaleInput,
  cartProblems,
  computeTotals,
  discountCents,
  distributeDiscount,
  saleFingerprint,
  toCents,
  type CartLine,
  type CartPayment,
} from './cart'

const line = (over: Partial<CartLine>): CartLine => ({
  key: 'l',
  kind: 'producto',
  refId: 'i1',
  name: 'Crema',
  quantity: 1,
  unitPriceCents: 10000,
  catalogPriceCents: 10000,
  staffId: null,
  ...over,
})
const pay = (over: Partial<CartPayment> = {}): CartPayment => ({
  key: 'p',
  methodId: 'cash',
  amountCents: 0,
  tenderedCents: null,
  reference: '',
  ...over,
})
const ctxFor = (lines: CartLine[], payments: CartPayment[], discount = 0, reason = '') => ({
  lines,
  payments,
  totals: computeTotals(lines, discount),
  discountReason: reason,
  requiresReference: (id: string) => id === 'card',
  isCash: (id: string) => id === 'cash',
})

describe('carrito del punto de venta', () => {
  it('convierte importes a centavos sin errores de coma flotante', () => {
    expect(toCents('200')).toBe(20000)
    expect(toCents('0.1')).toBe(10)
    expect(toCents('1,234.56')).toBe(123456)
    expect(toCents('12.345')).toBeNull()
    expect(toCents('-1')).toBeNull()
    expect(toCents('abc')).toBeNull()
  })

  it('reparte el descuento global con suma exacta y sin exceder ninguna línea', () => {
    const parts = distributeDiscount([10000, 20000, 333], 1001)
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1001)
    expect(parts[1]).toBeGreaterThan(parts[0]!)
    const capped = distributeDiscount([100, 50], 1000)
    expect(capped).toEqual([100, 50])
    expect(distributeDiscount([0, 0], 100)).toEqual([0, 0])
    // tres líneas iguales y un centavo indivisible: se asigna a una sola línea
    expect(distributeDiscount([100, 100, 100], 100).sort()).toEqual([33, 33, 34])
  })

  it('calcula descuentos por monto y por porcentaje', () => {
    expect(discountCents('monto', '40', 116000)).toBe(4000)
    expect(discountCents('porcentaje', '10', 116000)).toBe(11600)
    expect(discountCents('porcentaje', '120', 116000)).toBeNull()
    expect(discountCents('monto', '', 116000)).toBe(0)
  })

  it('totaliza servicio y productos con descuento distribuido', () => {
    const lines = [
      line({ key: 'a', kind: 'servicio', refId: 's1', name: 'Quiropodia', unitPriceCents: 60000, staffId: 't1' }),
      line({ key: 'b', quantity: 2, unitPriceCents: 20000 }),
    ]
    const t = computeTotals(lines, 4000)
    expect(t).toMatchObject({ subtotalCents: 100000, discountCents: 4000, totalCents: 96000 })
    expect(t.lineDiscounts).toEqual([2400, 1600])
  })

  it('señala lo que falta antes de cobrar, en lenguaje sencillo', () => {
    expect(cartProblems(ctxFor([], [pay()]))).toEqual(['Agregue al menos un servicio o producto.'])
    const service = line({ kind: 'servicio', refId: 's1', name: 'Quiropodia', unitPriceCents: null })
    const problems = cartProblems(ctxFor([service], [pay()]))
    expect(problems).toContain('Escriba el precio de «Quiropodia».')
    expect(problems).toContain('Elija el técnico que atendió «Quiropodia».')
    expect(cartProblems(ctxFor([line({})], [pay()], 1000))).toContain('Indique el motivo del descuento.')
    expect(cartProblems(ctxFor([line({})], [pay({ methodId: 'card' })]))).toContain(
      'Escriba la referencia del pago con tarjeta o transferencia.',
    )
    expect(cartProblems(ctxFor([line({})], [pay({ tenderedCents: 5000 })]))).toContain(
      'El efectivo recibido es menor que el monto a pagar en efectivo.',
    )
    expect(cartProblems(ctxFor([line({})], [pay()]))).toEqual([])
  })

  it('valida que los pagos combinados cubran exactamente el total', () => {
    const lines = [line({ unitPriceCents: 112000 })]
    const split = [
      pay({ key: 'a', amountCents: 50000 }),
      pay({ key: 'b', methodId: 'card', amountCents: 50000, reference: 'R1' }),
    ]
    expect(cartProblems(ctxFor(lines, split))[0]).toMatch(/Faltan C\$ 120\.00/)
    split[1]!.amountCents = 62000
    expect(cartProblems(ctxFor(lines, split))).toEqual([])
  })

  it('arma la solicitud de venta y su huella sin el identificador', () => {
    const lines = [
      line({ key: 'a', kind: 'servicio', refId: 's1', name: 'Quiropodia', unitPriceCents: 60000, staffId: 't1' }),
      line({ key: 'b', quantity: 2, unitPriceCents: 20000, staffId: 't1' }),
    ]
    const ctx = ctxFor(lines, [pay({ tenderedCents: 100000 })], 4000, ' Cliente frecuente ')
    const input = buildSaleInput({
      ...ctx,
      requestId: 'r1',
      branchId: 'b1',
      warehouseId: 'w1',
      patientId: null,
      appointmentId: null,
      customerName: '  Ana ',
    })
    expect(input).toMatchObject({
      customerName: 'Ana',
      discountReason: 'Cliente frecuente',
      warehouseId: 'w1',
      payments: [{ paymentMethodId: 'cash', amount: 960, tendered: 1000, reference: null }],
    })
    expect(input.lines).toEqual([
      { kind: 'servicio', itemId: null, serviceId: 's1', staffId: 't1', quantity: 1, unitPrice: 600, discount: 24 },
      { kind: 'producto', itemId: 'i1', serviceId: null, staffId: 't1', quantity: 2, unitPrice: 200, discount: 16 },
    ])
    expect(saleFingerprint(input)).toBe(saleFingerprint({ ...input, requestId: 'otro' }))
    const servicesOnly = buildSaleInput({
      ...ctxFor([lines[0]!], [pay()]),
      requestId: 'r',
      branchId: 'b1',
      warehouseId: 'w1',
      patientId: 'p1',
      appointmentId: null,
      customerName: 'x',
    })
    expect(servicesOnly.warehouseId).toBeNull()
    expect(servicesOnly.customerName).toBeNull()
  })
})
