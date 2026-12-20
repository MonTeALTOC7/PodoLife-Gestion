import { describe, expect, it } from 'vitest'
import { commissionSchema, itemSchema, percentFromRate, serviceSchema, staffSchema } from './schemas'

describe('validaciones de catálogos', () => {
  it('acepta importes con formato y deja vacío como pendiente', () => {
    const base = { name: 'Talco', sku: '', kind: 'producto', unitCode: 'unidad', minStock: '', isActive: true }
    expect(itemSchema.parse({ ...base, salePrice: 'C$ 1,250.50' }).salePrice).toBe(1250.5)
    expect(itemSchema.parse({ ...base, salePrice: '' }).salePrice).toBeNull()
    expect(itemSchema.safeParse({ ...base, salePrice: '920 o 300' }).success).toBe(false)
    expect(itemSchema.safeParse({ ...base, salePrice: '-5' }).success).toBe(false)
  })

  it('valida duración y tarifa de servicio', () => {
    expect(serviceSchema.parse({ name: 'Podología', durationMinutes: '45', isActive: true, price: '' })).toEqual({
      name: 'Podología',
      durationMinutes: 45,
      isActive: true,
      price: null,
    })
    expect(serviceSchema.safeParse({ name: 'X', durationMinutes: '2', isActive: true, price: '' }).success).toBe(false)
  })

  it('exige divisor válido y admite base salarial pendiente', () => {
    const v = { fullName: 'Persona', roleTitle: '', isTechnician: true, isActive: true, monthlyBaseSalary: '' }
    expect(staffSchema.parse({ ...v, salaryDayDivisor: '30' })).toMatchObject({
      monthlyBaseSalary: null,
      salaryDayDivisor: 30,
      roleTitle: null,
    })
    expect(staffSchema.safeParse({ ...v, salaryDayDivisor: '0' }).success).toBe(false)
  })

  it('convierte el porcentaje de comisión a fracción exacta', () => {
    const rule = {
      name: 'Productos',
      appliesTo: 'producto',
      ratePercent: '20',
      serviceId: 'x',
      staffId: '',
      validFrom: '2026-12-20',
      validTo: '',
      notes: '',
      isActive: true,
    }
    expect(commissionSchema.parse(rule)).toMatchObject({ rate: 0.2, serviceId: null })
    expect(commissionSchema.parse({ ...rule, ratePercent: '4,5 %' }).rate).toBe(0.045)
    expect(commissionSchema.safeParse({ ...rule, ratePercent: '120' }).success).toBe(false)
    expect(commissionSchema.parse({ ...rule, staffId: 's1' })).toMatchObject({ staffId: 's1', validTo: null })
    expect(commissionSchema.safeParse({ ...rule, validTo: '2026-12-01' }).success).toBe(false)
    expect(percentFromRate('0.040000')).toBe('4')
  })
})
