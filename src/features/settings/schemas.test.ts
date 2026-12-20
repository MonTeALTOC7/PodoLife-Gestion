import { describe, expect, it } from 'vitest'
import { branchSchema, clinicSchema, fieldErrors, paymentMethodSchema } from './schemas'

describe('validaciones de configuración', () => {
  it('normaliza códigos a mayúsculas y rechaza espacios', () => {
    expect(branchSchema.parse({ code: 'central', name: 'X', address: '', phone: '', isActive: true }).code).toBe(
      'CENTRAL',
    )
    const bad = branchSchema.safeParse({ code: 'con espacio', name: 'X', address: '', phone: '', isActive: true })
    expect(bad.success).toBe(false)
    if (!bad.success) expect(fieldErrors(bad.error).code).toMatch(/2 a 20/)
  })
  it('convierte textos opcionales vacíos en null', () => {
    const parsed = clinicSchema.parse({
      tradeName: ' Podo Life ',
      legalName: '',
      taxId: '',
      phone: '',
      email: '',
      address: '',
      receiptFooter: '',
    })
    expect(parsed).toMatchObject({ tradeName: 'Podo Life', legalName: null, email: null })
  })
  it('valida correo y nombre obligatorio', () => {
    const r = clinicSchema.safeParse({
      tradeName: '',
      legalName: '',
      taxId: '',
      phone: '',
      email: 'no-es-correo',
      address: '',
      receiptFooter: '',
    })
    expect(r.success).toBe(false)
    if (!r.success) expect(Object.keys(fieldErrors(r.error)).sort()).toEqual(['email', 'tradeName'])
  })
  it('convierte el orden numérico', () => {
    const r = paymentMethodSchema.parse({
      code: 'EFE',
      name: 'Efectivo',
      kind: 'efectivo',
      requiresReference: false,
      sortOrder: '3',
      isActive: true,
    })
    expect(r.sortOrder).toBe(3)
    expect(
      paymentMethodSchema.safeParse({
        code: 'EFE',
        name: 'E',
        kind: 'efectivo',
        requiresReference: false,
        sortOrder: '-1',
        isActive: true,
      }).success,
    ).toBe(false)
  })
})
