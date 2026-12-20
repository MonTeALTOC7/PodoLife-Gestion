import { describe, expect, it } from 'vitest'
import type { Patient } from '@/types/domain'
import { patientMatches } from './search'

const p: Patient = {
  id: '1',
  code: 'P-000012',
  fullName: 'María José Pérez',
  phone: '8888-0001',
  phoneAlt: null,
  email: null,
  nationalId: '001-ABC',
  birthDate: null,
  address: null,
  notes: null,
  whatsappConsent: false,
  isActive: true,
  createdAt: '',
}

describe('búsqueda de pacientes', () => {
  it('ignora acentos, mayúsculas y orden de palabras', () => {
    expect(patientMatches(p, 'perez maria')).toBe(true)
    expect(patientMatches(p, 'JOSE')).toBe(true)
    expect(patientMatches(p, 'gómez')).toBe(false)
  })
  it('busca por código, identificación y dígitos del teléfono', () => {
    expect(patientMatches(p, 'p-000012')).toBe(true)
    expect(patientMatches(p, '001-abc')).toBe(true)
    expect(patientMatches(p, '88880001')).toBe(true)
    expect(patientMatches(p, '0001')).toBe(true)
  })
})
