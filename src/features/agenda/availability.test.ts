import { describe, expect, it } from 'vitest'
import { clinicInstant } from '@/lib/clinic-time'
import type { ScheduleBlock } from '@/types/domain'
import { appointmentIssues, freeSlots, transitionBlocker, type AvailabilityContext } from './availability'

// Lunes 21/12/2026 (fecha ficticia de prueba).
const DAY = '2026-12-21'
const at = (time: string, day = DAY) => clinicInstant(day, time)

const block = (over: Partial<ScheduleBlock> = {}): ScheduleBlock => ({
  id: 'h1',
  staffId: 't1',
  branchId: 'b1',
  weekday: 1,
  startTime: '08:00',
  endTime: '17:00',
  breakStart: '12:00',
  breakEnd: '13:00',
  ...over,
})

function ctx(over: Partial<AvailabilityContext> = {}): AvailabilityContext {
  return {
    staff: [
      { id: 't1', isActive: true, isTechnician: true },
      { id: 'r1', isActive: true, isTechnician: false },
    ],
    services: [{ id: 's1', isActive: true, staffIds: ['t1'] }],
    branches: [
      { id: 'b1', isActive: true },
      { id: 'b2', isActive: true },
    ],
    patients: [
      { id: 'p1', isActive: true },
      { id: 'p2', isActive: true },
    ],
    schedules: [block(), block({ id: 'h2', branchId: 'b2', weekday: 2 })],
    timeOff: [],
    appointments: [],
    ...over,
  }
}

const query = (start: string, end: string, over = {}) => ({
  staffId: 't1',
  branchId: 'b1',
  serviceId: 's1',
  patientId: 'p1',
  startsAt: at(start),
  endsAt: at(end),
  ...over,
})
const codes = (c: AvailabilityContext, q: ReturnType<typeof query>) => appointmentIssues(c, q).map((i) => i.code)

describe('disponibilidad (réplica de appointment_issues)', () => {
  // Hallazgo 3 de la auditoría: una cita que termina a medianoche se compara como intervalo
  // completo del día de la clínica, no como hora 00:00.
  describe('citas que terminan a medianoche', () => {
    const night = (over: Partial<ScheduleBlock> = {}) =>
      block({ id: 'n1', startTime: '18:00', endTime: '23:59:59', breakStart: null, breakEnd: null, ...over })
    const midnight = (start: string, over = {}) => ({
      ...query(start, '00:00', over),
      endsAt: at('00:00', '2026-12-22'),
    })
    it('dentro de una jornada que llega al fin del día no queda fuera de horario', () => {
      expect(codes(ctx({ schedules: [night()] }), midnight('23:30'))).toEqual([])
    })
    it('jornada que termina antes de medianoche: fuera de horario', () => {
      expect(codes(ctx({ schedules: [night({ endTime: '23:00' })] }), midnight('22:30'))).toEqual(['fuera_horario'])
    })
    it('detecta otra sucursal en el tramo final del día', () => {
      const c = ctx({
        schedules: [night({ endTime: '23:00' }), night({ id: 'n2', branchId: 'b2', startTime: '23:00' })],
      })
      expect(codes(c, midnight('22:30'))).toEqual(expect.arrayContaining(['otra_sucursal', 'fuera_horario']))
    })
    it('descanso al final del día', () => {
      const c = ctx({ schedules: [night({ breakStart: '23:30', breakEnd: '23:59:59' })] })
      expect(codes(c, midnight('23:15'))).toEqual(['descanso'])
    })
  })
  it('sin avisos dentro de la jornada', () => {
    expect(codes(ctx(), query('09:00', '09:45'))).toEqual([])
  })
  it('intervalo inválido', () => {
    expect(codes(ctx(), query('10:00', '09:00'))).toEqual(['intervalo'])
  })
  it('bloquea técnico no habilitado, no técnico, servicio o sucursal inactivos', () => {
    expect(codes(ctx(), query('09:00', '09:30', { staffId: 'r1' }))).toEqual(expect.arrayContaining(['no_tecnico']))
    const c = ctx({ services: [{ id: 's1', isActive: true, staffIds: [] }] })
    expect(codes(c, query('09:00', '09:30'))).toContain('no_habilitado')
    const inactive = ctx({ branches: [{ id: 'b1', isActive: false }] })
    expect(codes(inactive, query('09:00', '09:30'))).toContain('sucursal_inactiva')
  })
  it('solapamiento con citas activas, contiguas permitidas', () => {
    const c = ctx({
      appointments: [
        { id: 'a1', staffId: 't1', patientId: 'p2', startsAt: at('09:00'), endsAt: at('10:00'), status: 'confirmada' },
        { id: 'a2', staffId: 't1', patientId: 'p2', startsAt: at('14:00'), endsAt: at('15:00'), status: 'cancelada' },
      ],
    })
    expect(codes(c, query('09:30', '10:30'))).toContain('solapada')
    expect(codes(c, query('10:00', '10:45'))).toEqual([])
    expect(codes(c, query('14:00', '14:30'))).toEqual([])
    // La propia cita se excluye al reprogramar.
    expect(codes(c, query('09:15', '10:00', { excludeId: 'a1' }))).toEqual([])
  })
  it('ausencia bloquea; descanso y fuera de jornada son avisos', () => {
    const c = ctx({
      timeOff: [{ id: 'x', staffId: 't1', startsAt: at('15:00'), endsAt: at('17:00'), kind: 'permiso', notes: null }],
    })
    const ausencia = appointmentIssues(c, query('16:00', '16:30'))
    expect(ausencia.find((i) => i.code === 'ausencia')?.blocking).toBe(true)
    const descanso = appointmentIssues(ctx(), query('11:30', '12:15'))
    expect(descanso).toEqual([expect.objectContaining({ code: 'descanso', blocking: false })])
    const fuera = appointmentIssues(ctx(), query('16:30', '17:30'))
    expect(fuera).toEqual([expect.objectContaining({ code: 'fuera_horario', blocking: false })])
  })
  it('jornada en otra sucursal bloquea', () => {
    const martes = { startsAt: at('09:00', '2026-12-22'), endsAt: at('09:30', '2026-12-22') }
    expect(codes(ctx(), { ...query('09:00', '09:30'), ...martes })).toContain('otra_sucursal')
  })
  it('paciente con otra cita es aviso, no bloqueo', () => {
    const c = ctx({
      appointments: [
        {
          id: 'a1',
          staffId: 'otro',
          patientId: 'p1',
          startsAt: at('09:00'),
          endsAt: at('10:00'),
          status: 'programada',
        },
      ],
    })
    expect(appointmentIssues(c, query('09:30', '10:00'))).toEqual([
      expect.objectContaining({ code: 'paciente_ocupado', blocking: false }),
    ])
  })
  it('cita que cruza la medianoche', () => {
    expect(codes(ctx(), query('23:30', '00:30', { endsAt: at('00:30', '2026-12-22') }))).toContain('mismo_dia')
  })
})

describe('horarios libres', () => {
  it('respeta jornada, descanso, citas y ausencias', () => {
    const c = ctx({
      appointments: [
        { id: 'a1', staffId: 't1', patientId: 'p2', startsAt: at('08:00'), endsAt: at('09:00'), status: 'programada' },
      ],
      timeOff: [{ id: 'x', staffId: 't1', startsAt: at('15:00'), endsAt: at('17:00'), kind: 'permiso', notes: null }],
    })
    const slots = freeSlots(c, { staffId: 't1', branchId: 'b1', dateKey: DAY, duration: 60, step: 60 })
    expect(slots).toEqual([at('09:00'), at('10:00'), at('11:00'), at('13:00'), at('14:00')])
  })
  it('sin jornada no hay horarios', () => {
    expect(freeSlots(ctx(), { staffId: 't1', branchId: 'b2', dateKey: DAY, duration: 30 })).toEqual([])
  })
})

describe('transiciones de estado', () => {
  const now = new Date(at('10:00'))
  it('aplica las reglas de set_appointment_status', () => {
    expect(transitionBlocker({ status: 'programada', startsAt: at('11:00') }, 'confirmada', now)).toBeNull()
    expect(transitionBlocker({ status: 'finalizada', startsAt: at('09:00') }, 'cancelada', now)).toMatch(/no permitido/)
    expect(transitionBlocker({ status: 'confirmada', startsAt: at('11:00') }, 'no_asistio', now)).toMatch(/a partir/)
    expect(transitionBlocker({ status: 'confirmada', startsAt: at('09:00') }, 'no_asistio', now)).toBeNull()
    expect(
      transitionBlocker({ status: 'programada', startsAt: at('09:00', '2026-12-22') }, 'en_atencion', now),
    ).toMatch(/día de la cita/)
    expect(transitionBlocker({ status: 'programada', startsAt: at('16:00') }, 'en_atencion', now)).toBeNull()
  })
})
