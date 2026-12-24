import { describe, expect, it } from 'vitest'
import type { Sale } from '@/types/domain'
import { receiptText } from './receipt-text'

const sale = {
  number: 'V-000123',
  status: 'confirmada',
  soldAt: '2026-12-24T15:00:00Z',
  patientName: null,
  customerName: 'Cliente Ficticio',
  lines: [{ quantity: '2.000', description: 'Crema demo', lineTotal: '300.00' }],
  subtotal: '300.00',
  discountTotal: '20.00',
  total: '280.00',
  changeTotal: '20.00',
  payments: [{ methodName: 'Efectivo', amount: '280.00' }],
} as unknown as Sale

describe('receiptText', () => {
  it('repite los importes del comprobante', () => {
    const text = receiptText(sale, undefined)
    expect(text).toContain('V-000123')
    expect(text).toContain('2 × Crema demo: C$300.00')
    expect(text).toContain('Descuento: −C$20.00')
    expect(text).toContain('TOTAL: C$280.00')
    expect(text).toContain('Cambio: C$20.00')
    expect(text).not.toContain('ANULADA')
  })

  it('marca una venta anulada', () => {
    expect(receiptText({ ...sale, status: 'anulada' }, undefined)).toContain('(ANULADA)')
  })
})
