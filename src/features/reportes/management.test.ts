import { describe, expect, it } from 'vitest'
import { cashTotals, operatingResult } from './management'

describe('reporte gerencial', () => {
  it('las compras no restan del resultado', () => {
    const r = operatingResult({
      sales: '880.00',
      productCost: '100.00',
      suppliesCost: '0.00',
      expenses: '50.00',
      salaries: '400.00',
      commissions: '30.00',
      purchases: '900.00',
      linesWithoutCost: 0,
    })
    expect(r.value).toBe(300)
    expect(r.outlays).toBe(580)
  })

  it('separa entradas y salidas de dinero', () => {
    const flow = (concept: string, amount: string) => ({ concept, method: 'Efectivo', kind: 'efectivo', amount })
    expect(
      cashTotals([flow('venta', '880.00'), flow('gasto', '-900.00'), flow('aporte_propietario', '20.00')]),
    ).toEqual({ in: 900, out: 900, net: 0 })
  })
})
