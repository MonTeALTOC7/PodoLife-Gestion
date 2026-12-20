import { describe, expect, it } from 'vitest'
import { clinicInstant, clinicParts, clinicTime, minutesToTime, timeToMinutes, weekdayOfKey } from './clinic-time'

describe('hora de la clínica (America/Managua, UTC−6)', () => {
  it('convierte fecha y hora local en instante UTC', () => {
    expect(clinicInstant('2026-12-21', '09:30')).toBe('2026-12-21T15:30:00.000Z')
    expect(clinicInstant('2026-12-21', '20:00')).toBe('2026-12-22T02:00:00.000Z')
  })
  it('obtiene fecha, minutos y día ISO locales sin depender de la zona del equipo', () => {
    // 01:00 UTC del 22 = 19:00 del 21 en Managua (lunes).
    expect(clinicParts('2026-12-22T01:00:00Z')).toEqual({ dateKey: '2026-12-21', minutes: 19 * 60, weekday: 1 })
    expect(weekdayOfKey('2026-12-27')).toBe(7)
    expect(clinicTime('2026-12-21T15:05:00Z')).toBe('09:05')
  })
  it('trata 23:59:59 como fin del día', () => {
    expect(timeToMinutes('23:59:59')).toBe(1440)
    expect(timeToMinutes('08:15')).toBe(495)
    expect(minutesToTime(495)).toBe('08:15')
  })
})
