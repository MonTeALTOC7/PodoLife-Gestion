import { clinicInstant, clinicParts, overlaps, timeToMinutes } from '@/lib/clinic-time'
import {
  OCCUPYING_STATUSES,
  type AppointmentStatus,
  type AvailabilityIssue,
  type AvailabilityQuery,
  type ScheduleBlock,
  type TimeOff,
} from '@/types/domain'

/**
 * Reglas de disponibilidad. Réplica de `public.appointment_issues` (PostgreSQL), que es la
 * autoridad: la interfaz la usa para mostrar avisos antes de enviar y el modo QA para simular
 * la base de datos. Las pruebas unitarias y SQL cubren los mismos casos.
 */
export interface AvailabilityContext {
  staff: { id: string; isActive: boolean; isTechnician: boolean }[]
  services: { id: string; isActive: boolean; staffIds: string[] }[]
  branches: { id: string; isActive: boolean }[]
  patients: { id: string; isActive: boolean }[]
  schedules: ScheduleBlock[]
  timeOff: TimeOff[]
  appointments: {
    id: string
    staffId: string
    patientId: string
    startsAt: string
    endsAt: string
    status: AppointmentStatus
  }[]
}

const ms = (iso: string) => new Date(iso).getTime()
const issue = (code: string, message: string, blocking: boolean): AvailabilityIssue => ({ code, message, blocking })

export function appointmentIssues(ctx: AvailabilityContext, q: AvailabilityQuery): AvailabilityIssue[] {
  const out: AvailabilityIssue[] = []
  const start = ms(q.startsAt)
  const end = ms(q.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return [issue('intervalo', 'La hora de fin debe ser posterior al inicio.', true)]
  }
  const s = clinicParts(q.startsAt)
  const e = clinicParts(q.endsAt)
  const endsAtMidnight = e.minutes === 0
  const endMinutes = endsAtMidnight && e.dateKey !== s.dateKey ? 1440 : e.minutes
  if (e.dateKey !== s.dateKey && !endsAtMidnight) {
    out.push(issue('mismo_dia', 'La cita debe iniciar y terminar el mismo día.', true))
  }

  const staff = ctx.staff.find((x) => x.id === q.staffId)
  if (!staff || !staff.isActive) out.push(issue('tecnico_inactivo', 'El técnico no existe o está inactivo.', true))
  else if (!staff.isTechnician)
    out.push(issue('no_tecnico', 'La persona seleccionada no está marcada como técnico.', true))

  const service = ctx.services.find((x) => x.id === q.serviceId)
  if (!service || !service.isActive)
    out.push(issue('servicio_inactivo', 'El servicio no existe o está inactivo.', true))
  else if (!service.staffIds.includes(q.staffId))
    out.push(
      issue(
        'no_habilitado',
        'El técnico no está habilitado para este servicio (Servicios → técnicos habilitados).',
        true,
      ),
    )

  const branch = ctx.branches.find((x) => x.id === q.branchId)
  if (!branch || !branch.isActive) out.push(issue('sucursal_inactiva', 'La sucursal no existe o está inactiva.', true))

  if (q.patientId) {
    const patient = ctx.patients.find((x) => x.id === q.patientId)
    if (!patient || !patient.isActive)
      out.push(issue('paciente_inactivo', 'El paciente no existe o está inactivo.', true))
  }

  if (ctx.timeOff.some((t) => t.staffId === q.staffId && overlaps(ms(t.startsAt), ms(t.endsAt), start, end))) {
    out.push(issue('ausencia', 'El técnico tiene una ausencia registrada en ese horario.', true))
  }

  const occupying = (a: AvailabilityContext['appointments'][number], statuses: readonly AppointmentStatus[]) =>
    statuses.includes(a.status) && a.id !== q.excludeId && overlaps(ms(a.startsAt), ms(a.endsAt), start, end)

  if (ctx.appointments.some((a) => a.staffId === q.staffId && occupying(a, OCCUPYING_STATUSES))) {
    out.push(issue('solapada', 'El técnico ya tiene una cita en ese horario.', true))
  }

  const sameDay = ctx.schedules.filter((b) => b.staffId === q.staffId && b.weekday === s.weekday)
  if (
    sameDay.some(
      (b) =>
        b.branchId !== q.branchId &&
        overlaps(timeToMinutes(b.startTime), timeToMinutes(b.endTime), s.minutes, endMinutes),
    )
  ) {
    out.push(issue('otra_sucursal', 'En ese horario el técnico trabaja en otra sucursal.', true))
  }

  const block = sameDay.find(
    (b) =>
      b.branchId === q.branchId && timeToMinutes(b.startTime) <= s.minutes && timeToMinutes(b.endTime) >= endMinutes,
  )
  if (!block) {
    out.push(issue('fuera_horario', 'Fuera de la jornada registrada del técnico en esta sucursal.', false))
  } else if (
    block.breakStart &&
    block.breakEnd &&
    overlaps(timeToMinutes(block.breakStart), timeToMinutes(block.breakEnd), s.minutes, endMinutes)
  ) {
    out.push(issue('descanso', 'Coincide con el descanso del técnico.', false))
  }

  if (
    q.patientId &&
    ctx.appointments.some(
      (a) => a.patientId === q.patientId && occupying(a, ['programada', 'confirmada', 'en_atencion']),
    )
  ) {
    out.push(issue('paciente_ocupado', 'El paciente ya tiene otra cita a esa hora.', false))
  }
  return out
}

export interface WorkWindow {
  branchId: string
  start: number
  end: number
  breakStart: number | null
  breakEnd: number | null
}

/** Jornadas de un técnico en un día (minutos locales). */
export function workWindows(schedules: ScheduleBlock[], staffId: string, weekday: number): WorkWindow[] {
  return schedules
    .filter((b) => b.staffId === staffId && b.weekday === weekday)
    .map((b) => ({
      branchId: b.branchId,
      start: timeToMinutes(b.startTime),
      end: timeToMinutes(b.endTime),
      breakStart: b.breakStart ? timeToMinutes(b.breakStart) : null,
      breakEnd: b.breakEnd ? timeToMinutes(b.breakEnd) : null,
    }))
    .sort((a, b) => a.start - b.start)
}

/**
 * Horarios libres reales de un técnico en una sucursal y fecha: dentro de la jornada,
 * fuera del descanso, sin ausencias ni citas que ocupen el horario.
 */
export function freeSlots(
  ctx: Pick<AvailabilityContext, 'schedules' | 'timeOff' | 'appointments'>,
  params: { staffId: string; branchId: string; dateKey: string; duration: number; step?: number; notBefore?: string },
): string[] {
  const step = params.step ?? 15
  const weekday = clinicParts(clinicInstant(params.dateKey, '12:00')).weekday
  const notBefore = params.notBefore ? ms(params.notBefore) : -Infinity
  const busy = [
    ...ctx.timeOff.filter((t) => t.staffId === params.staffId).map((t) => [ms(t.startsAt), ms(t.endsAt)] as const),
    ...ctx.appointments
      .filter((a) => a.staffId === params.staffId && OCCUPYING_STATUSES.includes(a.status))
      .map((a) => [ms(a.startsAt), ms(a.endsAt)] as const),
  ]
  const slots: string[] = []
  for (const w of workWindows(ctx.schedules, params.staffId, weekday)) {
    if (w.branchId !== params.branchId) continue
    for (let t = w.start; t + params.duration <= w.end; t += step) {
      const tEnd = t + params.duration
      if (w.breakStart !== null && w.breakEnd !== null && overlaps(w.breakStart, w.breakEnd, t, tEnd)) continue
      const iso = clinicInstant(params.dateKey, `${Math.floor(t / 60)}:${t % 60}`)
      const a = ms(iso)
      const b = a + params.duration * 60_000
      if (a < notBefore) continue
      if (busy.some(([x, y]) => overlaps(x, y, a, b))) continue
      slots.push(iso)
    }
  }
  return slots
}

/** Transiciones de estado permitidas (réplica de `set_appointment_status`). */
export const STATUS_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  programada: ['confirmada', 'en_atencion', 'cancelada', 'no_asistio'],
  confirmada: ['en_atencion', 'cancelada', 'no_asistio'],
  en_atencion: ['finalizada'],
  finalizada: [],
  cancelada: [],
  no_asistio: [],
}

/** Motivo por el que una transición no está disponible ahora (null = permitida). */
export function transitionBlocker(
  appointment: { status: AppointmentStatus; startsAt: string },
  to: AppointmentStatus,
  now: Date = new Date(),
): string | null {
  if (!STATUS_TRANSITIONS[appointment.status].includes(to)) {
    return `Cambio de estado no permitido: de «${appointment.status}» a «${to}».`
  }
  if (to === 'en_atencion' && clinicParts(appointment.startsAt).dateKey > clinicParts(now).dateKey) {
    return 'Solo se inicia la atención el día de la cita.'
  }
  if (to === 'no_asistio' && now.getTime() < ms(appointment.startsAt)) {
    return 'La inasistencia se registra a partir de la hora de la cita.'
  }
  return null
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  programada: 'Programada',
  confirmada: 'Confirmada',
  en_atencion: 'En atención',
  finalizada: 'Finalizada',
  cancelada: 'Cancelada',
  no_asistio: 'No asistió',
}
