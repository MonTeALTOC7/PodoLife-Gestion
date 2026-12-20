import { describe, expect, it } from 'vitest'
import { pickCurrentPrice } from './current-price'

type Row = { valid_from: string; price: string | null }
const read = (r: Row) => r.price
const none: Row[] = []

describe('pickCurrentPrice', () => {
  it('elige la tarifa más reciente no futura', () => {
    const prices = [
      { valid_from: '2026-01-01', price: '100' },
      { valid_from: '2026-06-15', price: '120' },
      { valid_from: '2027-01-01', price: '150' },
    ]
    expect(pickCurrentPrice(prices, read, '2026-12-20')).toBe('120')
  })
  it('devuelve null si no hay tarifa vigente', () => {
    expect(pickCurrentPrice(none, read, '2026-12-20')).toBeNull()
    expect(pickCurrentPrice([{ valid_from: '2027-01-01', price: '1' }], read, '2026-12-20')).toBeNull()
    expect(pickCurrentPrice<Row>(null, read)).toBeNull()
  })
  it('respeta un valor nulo vigente (base pendiente)', () => {
    expect(pickCurrentPrice([{ valid_from: '2026-01-01', price: null }], read, '2026-12-20')).toBeNull()
  })
})
