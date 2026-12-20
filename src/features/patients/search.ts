import { normalizeSearch } from '@/lib/format'
import type { Patient } from '@/types/domain'

/**
 * Búsqueda de pacientes por nombre (sin acentos ni mayúsculas), código, identificación,
 * correo o dígitos del teléfono. Equivale a `patients.search_text` en la base.
 */
export function patientMatches(p: Patient, query: string): boolean {
  const q = normalizeSearch(query)
  if (!q) return true
  const haystack = normalizeSearch([p.fullName, p.code, p.nationalId ?? '', p.email ?? ''].join(' '))
  if (q.split(' ').every((part) => haystack.includes(part))) return true
  const digits = query.replace(/\D/g, '')
  if (digits.length >= 3) {
    return [p.phone, p.phoneAlt].some((ph) => ph && ph.replace(/\D/g, '').includes(digits))
  }
  return false
}
