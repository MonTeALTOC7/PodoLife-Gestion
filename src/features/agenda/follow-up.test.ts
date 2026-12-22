import { describe, expect, it } from 'vitest'
import type { Appointment } from '@/types/domain'
import { followUpHref, upcomingAppointment } from './follow-up'

const appt = (id: string, startsAt: string, status: Appointment['status']): Appointment =>
  ({
    id,
    startsAt,
    endsAt: new Date(new Date(startsAt).getTime() + 45 * 60_000).toISOString(),
    status,
  }) as Appointment

describe('cita de seguimiento', () => {
  it('precarga paciente, servicio, técnico y sucursal sin tocar los filtros de la agenda', () => {
    const url = new URL(followUpHref({ patientId: 'p1', serviceId: 's1', staffId: 't1', branchId: 'b1' }), 'http://x')
    expect(url.pathname).toBe('/agenda')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      nuevo: 'cita',
      seguimiento: '1',
      paciente: 'p1',
      servicio: 's1',
      tecnico_cita: 't1',
      sucursal_cita: 'b1',
    })
    expect(url.searchParams.has('tecnico')).toBe(false)
    expect(url.searchParams.has('sucursal')).toBe(false)
  })
  it('omite los datos que no se conocen', () => {
    expect(followUpHref({ patientId: 'p1', serviceId: null })).toBe('/agenda?nuevo=cita&seguimiento=1&paciente=p1')
  })
  it('encuentra la próxima cita activa y descarta la atendida, las cerradas y las pasadas', () => {
    const now = new Date('2026-12-22T15:00:00Z').getTime()
    const list = [
      appt('atendida', '2026-12-22T14:00:00Z', 'confirmada'),
      appt('pasada', '2026-12-21T14:00:00Z', 'programada'),
      appt('cancelada', '2026-12-23T14:00:00Z', 'cancelada'),
      appt('lejana', '2027-01-20T14:00:00Z', 'programada'),
      appt('proxima', '2027-01-05T14:00:00Z', 'confirmada'),
    ]
    expect(upcomingAppointment(list, now, 'atendida')?.id).toBe('proxima')
    expect(upcomingAppointment([list[0]!, list[1]!], now, 'atendida')).toBeUndefined()
  })
})
