import { describe, expect, it } from 'vitest'
import type { Appointment } from '@/types/domain'
import { resolveAppointmentCharge } from './appointmentCharge'

const appt = (over: Partial<Appointment> = {}) =>
  ({ id: 'c1', status: 'finalizada', serviceId: 's1', patientName: 'Paciente Ficticio', ...over }) as Appointment

describe('cobro desde la cita', () => {
  const services = new Set(['s1'])

  it('carga la cita de hoy cobrable, sin venta y con servicio activo', () => {
    for (const status of ['programada', 'confirmada', 'en_atencion', 'finalizada'] as const)
      expect(resolveAppointmentCharge('c1', [appt({ status })], new Set(), services).kind).toBe('lista')
  })

  it('no carga una cita inexistente o de otro día', () => {
    expect(resolveAppointmentCharge('otra', [appt()], new Set(), services)).toEqual({ kind: 'no-encontrada' })
    expect(resolveAppointmentCharge('c1', [], new Set(), services)).toEqual({ kind: 'no-encontrada' })
  })

  it('no carga una cita ya cobrada', () => {
    expect(resolveAppointmentCharge('c1', [appt()], new Set(['c1']), services).kind).toBe('cobrada')
  })

  it('no carga una cita cancelada o con inasistencia', () => {
    for (const status of ['cancelada', 'no_asistio'] as const)
      expect(resolveAppointmentCharge('c1', [appt({ status })], new Set(), services).kind).toBe('no-cobrable')
  })

  it('no carga una cita cuyo servicio ya no está activo', () => {
    expect(resolveAppointmentCharge('c1', [appt()], new Set(), new Set()).kind).toBe('servicio-no-disponible')
  })
})
