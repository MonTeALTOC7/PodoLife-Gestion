import { describe, expect, it } from 'vitest'
import type { CommissionRule } from '@/types/domain'
import { rulesForStaff } from './staff-rules'

const rule = (id: string, extra: Partial<CommissionRule>): CommissionRule =>
  ({ id, name: id, isActive: true, staffId: null, validFrom: '2026-01-01', validTo: null, ...extra }) as CommissionRule

describe('comisiones de una persona', () => {
  it('muestra las individuales primero y luego las generales vigentes hoy', () => {
    const rules = [
      rule('general', {}),
      rule('propia', { staffId: 's1' }),
      rule('de-otra', { staffId: 's2' }),
      rule('cerrada', { validTo: '2026-06-30' }),
      rule('programada', { validFrom: '2027-01-01' }),
      rule('inactiva', { isActive: false }),
    ]
    expect(rulesForStaff(rules, 's1', '2026-12-22').map((r) => r.id)).toEqual(['propia', 'general'])
  })
})
