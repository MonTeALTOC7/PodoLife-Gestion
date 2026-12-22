import { describe, expect, it } from 'vitest'
import { commissionConcept } from './commission-concept'

describe('commissionConcept', () => {
  it('agrega la fecha de la atención cuando se cobró otro día', () => {
    expect(
      commissionConcept({ description: 'Pedicure clínica', businessDate: '2026-12-22', attentionDate: '2026-12-18' }),
    ).toBe('Pedicure clínica · atención del 18 dic 2026')
  })

  it('no la repite si coincide con la fecha del cobro ni la inventa si no hay cita', () => {
    const base = { description: 'Pedicure clínica', businessDate: '2026-12-22' }
    expect(commissionConcept({ ...base, attentionDate: '2026-12-22' })).toBe('Pedicure clínica')
    expect(commissionConcept({ ...base, attentionDate: null })).toBe('Pedicure clínica')
  })
})
