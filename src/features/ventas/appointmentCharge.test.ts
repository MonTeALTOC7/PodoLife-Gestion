import { describe, expect, it } from 'vitest'
import { clinicInstant } from '@/lib/clinic-time'
import type { Appointment } from '@/types/domain'
import { chargeableOn, daysSince, pendingChargesRange, resolveAppointmentCharge } from './appointmentCharge'

const TODAY = '2026-12-22'
const at = (day: string) => clinicInstant(day, '10:00')
const appt = (over: Partial<Appointment> = {}) =>
  ({
    id: 'c1',
    status: 'finalizada',
    serviceId: 's1',
    startsAt: at(TODAY),
    patientName: 'Paciente Ficticio',
    ...over,
  }) as Appointment

describe('cobro desde la cita', () => {
  const services = new Set(['s1'])
  const resolve = (a: Appointment | null, charged = false, active = services) =>
    resolveAppointmentCharge(a, TODAY, charged, active)

  it('carga la cita de hoy cobrable, sin venta y con servicio activo', () => {
    for (const status of ['programada', 'confirmada', 'en_atencion', 'finalizada'] as const)
      expect(resolve(appt({ status })).kind).toBe('lista')
  })

  it('carga una atención finalizada de un día anterior (cobro al día siguiente o atrasado)', () => {
    expect(resolve(appt({ startsAt: at('2026-12-21') })).kind).toBe('lista')
    expect(resolve(appt({ startsAt: at('2026-09-01') })).kind).toBe('lista')
  })

  it('no carga una cita de un día anterior que no se finalizó, ni una futura', () => {
    for (const status of ['programada', 'confirmada', 'en_atencion'] as const)
      expect(resolve(appt({ status, startsAt: at('2026-12-21') })).kind).toBe('otro-dia')
    expect(resolve(appt({ status: 'confirmada', startsAt: at('2026-12-23') })).kind).toBe('otro-dia')
  })

  it('no carga una cita inexistente', () => {
    expect(resolve(null)).toEqual({ kind: 'no-encontrada' })
  })

  it('no carga una cita ya cobrada, sea de hoy o de un día anterior', () => {
    expect(resolve(appt(), true).kind).toBe('cobrada')
    expect(resolve(appt({ startsAt: at('2026-12-20') }), true).kind).toBe('cobrada')
  })

  it('no carga una cita cancelada o con inasistencia', () => {
    for (const status of ['cancelada', 'no_asistio'] as const) {
      expect(resolve(appt({ status })).kind).toBe('no-cobrable')
      expect(resolve(appt({ status, startsAt: at('2026-12-01') })).kind).toBe('no-cobrable')
    }
  })

  it('no carga una cita cuyo servicio ya no está activo', () => {
    expect(resolve(appt(), false, new Set()).kind).toBe('servicio-no-disponible')
  })
})

describe('pendientes de días anteriores', () => {
  it('consulta un rango acotado que termina al iniciar hoy', () => {
    const r = pendingChargesRange(TODAY)
    expect(r.before).toBe(clinicInstant(TODAY, '00:00'))
    expect(r.from).toBe(clinicInstant('2026-06-25', '00:00'))
    expect(r.limit).toBe(30)
  })

  it('cuenta los días de atraso en la zona de la clínica', () => {
    expect(daysSince(at(TODAY), TODAY)).toBe(0)
    expect(daysSince(at('2026-12-21'), TODAY)).toBe(1)
    expect(daysSince(clinicInstant('2026-12-21', '23:30'), TODAY)).toBe(1)
    expect(daysSince(at('2026-11-22'), TODAY)).toBe(30)
  })

  it('distingue fecha y estado cobrables', () => {
    expect(chargeableOn({ startsAt: at('2026-12-21'), status: 'finalizada' }, TODAY)).toBe(true)
    expect(chargeableOn({ startsAt: at('2026-12-21'), status: 'confirmada' }, TODAY)).toBe(false)
    expect(chargeableOn({ startsAt: at(TODAY), status: 'confirmada' }, TODAY)).toBe(true)
  })
})
