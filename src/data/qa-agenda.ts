/**
 * Pacientes y agenda del modo QA (datos FICTICIOS en la pestaña).
 * Replica las reglas de PostgreSQL (`schedule_appointment`, `reschedule_appointment`,
 * `set_appointment_status`, `sync_appointment_reminders`) para demostrar y probar la interfaz.
 * La autoridad sigue siendo la base de datos: las pruebas SQL cubren las mismas reglas.
 */
import { appointmentIssues, transitionBlocker } from '@/features/agenda/availability'
import { patientMatches } from '@/features/patients/search'
import { addMinutes, clinicInstant } from '@/lib/clinic-time'
import { addDays } from '@/lib/format'
import type { Permission, PatientNote } from '@/types/access'
import type {
  Appointment,
  AppointmentChannel,
  AppointmentEvent,
  AppointmentEventKind,
  AppointmentStatus,
  Branch,
  Patient,
  PatientInput,
  Reminder,
  ReminderSettings,
  ScheduleAppointmentInput,
  ScheduleBlock,
  ServiceRow,
  StaffMember,
  TimeOff,
} from '@/types/domain'
import { AppError } from './errors'
import type { AgendaGateway, PatientsGateway } from './gateway'

export interface QaAppointment {
  id: string
  branchId: string
  staffId: string
  patientId: string
  serviceId: string
  startsAt: string
  endsAt: string
  status: AppointmentStatus
  channel: AppointmentChannel
  notes: string | null
  outsideSchedule: boolean
  statusReason: string | null
  version: number
  requestId: string | null
}

export interface QaReminder {
  id: string
  appointmentId: string
  offsetMinutes: number
  forStartsAt: string
  dueAt: string
  status: Reminder['status']
  channel: Reminder['channel']
  handledAt: string | null
}

export interface QaAgendaState {
  patients: Patient[]
  patientSeq: number
  appointments: QaAppointment[]
  events: AppointmentEvent[]
  eventSeq: number
  schedules: ScheduleBlock[]
  timeOff: TimeOff[]
  reminders: QaReminder[]
  reminderSettings: ReminderSettings
  /** Notas clínicas (solo se agregan). Opcional: estados guardados antes de V0.2 no la traen. */
  notes?: PatientNote[]
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: true,
  offsetsMinutes: [1440, 120],
  whatsappTemplate:
    'Hola {paciente}, le recordamos su cita de {servicio} en {clinica} el {fecha} a las {hora} con {tecnico}. Sucursal: {sucursal}. Responda para confirmar o reprogramar.',
  countryCode: '505',
}

export function emptyAgenda(): QaAgendaState {
  return {
    patients: [],
    patientSeq: 0,
    appointments: [],
    events: [],
    eventSeq: 0,
    schedules: [],
    timeOff: [],
    reminders: [],
    reminderSettings: { ...DEFAULT_REMINDER_SETTINGS },
  }
}

interface Host {
  staff: StaffMember[]
  services: ServiceRow[]
  branches: Branch[]
  agenda: QaAgendaState
  /** Citas con venta confirmada (réplica de `sales_appointment_once`). */
  chargedAppointmentIds?: () => ReadonlySet<string>
}

const ACTIVE_FOR_REMINDERS: AppointmentStatus[] = ['programada', 'confirmada']
const PAST_TOLERANCE_MS = 15 * 60_000

/** Réplica de `_ensure_appointment_reminders`: crea los que faltan, reactiva anulados, respeta enviados. */
export function ensureReminders(agenda: QaAgendaState, appt: QaAppointment, now = Date.now(), newId = randomId) {
  const settings = agenda.reminderSettings
  if (!ACTIVE_FOR_REMINDERS.includes(appt.status) || !settings.enabled) return
  const mine = agenda.reminders.filter((r) => r.appointmentId === appt.id)
  mine
    .filter((r) => r.status === 'pendiente' && !settings.offsetsMinutes.includes(r.offsetMinutes))
    .forEach((r) => (r.status = 'anulado'))
  const start = new Date(appt.startsAt).getTime()
  for (const offset of settings.offsetsMinutes) {
    const due = start - offset * 60_000
    if (due <= now) continue
    const same = mine.find((r) => r.offsetMinutes === offset && new Date(r.forStartsAt).getTime() === start)
    if (same) {
      if (same.status === 'anulado') Object.assign(same, { status: 'pendiente', channel: null, handledAt: null })
      continue
    }
    agenda.reminders.push({
      id: newId(),
      appointmentId: appt.id,
      offsetMinutes: offset,
      forStartsAt: new Date(start).toISOString(),
      dueAt: new Date(due).toISOString(),
      status: 'pendiente',
      channel: null,
      handledAt: null,
    })
  }
}

/**
 * Réplica de `sync_appointment_reminders`. `previousStart` es la hora anterior (cambio de hora real)
 * o `undefined` en el alta y `null` en un cambio de estado sin cambio de hora.
 */
export function syncReminders(
  agenda: QaAgendaState,
  appt: QaAppointment,
  previousStart?: string | null,
  now = Date.now(),
  newId = randomId,
) {
  const pending = agenda.reminders.filter((r) => r.appointmentId === appt.id && r.status === 'pendiente')
  if (!ACTIVE_FOR_REMINDERS.includes(appt.status)) {
    pending.forEach((r) => (r.status = 'anulado'))
    return
  }
  if (previousStart === undefined) {
    ensureReminders(agenda, appt, now, newId)
  } else if (previousStart !== null && new Date(previousStart).getTime() !== new Date(appt.startsAt).getTime()) {
    const start = new Date(appt.startsAt).getTime()
    pending.filter((r) => new Date(r.forStartsAt).getTime() !== start).forEach((r) => (r.status = 'anulado'))
    ensureReminders(agenda, appt, now, newId)
  }
}

/** Réplica de `resync_reminders_on_settings`. */
export function resyncRemindersOnSettings(
  agenda: QaAgendaState,
  previous: { enabled: boolean; offsetsMinutes: number[] },
  now = Date.now(),
) {
  const next = agenda.reminderSettings
  if (previous.enabled === next.enabled && previous.offsetsMinutes.join() === next.offsetsMinutes.join()) return
  const future = agenda.appointments.filter((x) => new Date(x.startsAt).getTime() > now)
  if (!next.enabled) {
    const ids = new Set(future.map((x) => x.id))
    agenda.reminders
      .filter((r) => r.status === 'pendiente' && ids.has(r.appointmentId))
      .forEach((r) => (r.status = 'anulado'))
    return
  }
  for (const appt of future) ensureReminders(agenda, appt, now)
}

/**
 * Réplica de `_appointment_request_fingerprint`: todo lo que define la solicitud original, incluida la
 * intención de usar la duración del servicio (null) frente a una duración explícita.
 */
function requestFingerprint(input: ScheduleAppointmentInput) {
  return {
    patient_id: input.patientId,
    service_id: input.serviceId,
    staff_id: input.staffId,
    branch_id: input.branchId,
    starts_at: new Date(input.startsAt).getTime(),
    duration_minutes: input.durationMinutes,
    channel: input.channel,
    notes: input.notes?.trim() || null,
    force: input.force,
  }
}

function randomId() {
  return `qa-${Math.random().toString(36).slice(2, 10)}`
}

const PHONE_RE = /^\+?[0-9 ()-]{6,24}$/
const NATIONAL_ID_RE = /^[A-Z0-9-]{4,24}$/
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/i

function validatePatient(input: PatientInput, today: string): PatientInput {
  const fullName = input.fullName.trim().replace(/\s+/g, ' ')
  if (fullName.length < 2 || fullName.length > 160) throw new AppError('invalid', 'Indique el nombre completo.')
  const nationalId = input.nationalId ? input.nationalId.trim().toUpperCase() : null
  for (const phone of [input.phone, input.phoneAlt]) {
    if (phone && !PHONE_RE.test(phone)) throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
  }
  if (input.email && !EMAIL_RE.test(input.email)) {
    throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
  }
  if (nationalId && !NATIONAL_ID_RE.test(nationalId)) {
    throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
  }
  if (input.birthDate && input.birthDate > today) {
    throw new AppError('invalid', 'La fecha de nacimiento no puede ser futura.')
  }
  return { ...input, fullName, nationalId }
}

export function createQaPatientsAndAgenda(
  host: () => Host,
  io: {
    guard: () => Promise<void>
    persist: () => void
    today: () => string
    clinicName: () => string
    actor?: () => { id: string; name: string }
    can?: (permission: Permission) => boolean
    /** Ficha a la que está limitada la sesión (técnico); undefined = sin límite. Réplica de la RLS. */
    scope?: () => string | null | undefined
  },
): { patients: PatientsGateway; agenda: AgendaGateway } {
  const ag = () => host().agenda

  const hydrate = (a: QaAppointment): Appointment => {
    const h = host()
    const patient = h.agenda.patients.find((p) => p.id === a.patientId)
    return {
      id: a.id,
      branchId: a.branchId,
      branchName: h.branches.find((b) => b.id === a.branchId)?.name ?? '—',
      staffId: a.staffId,
      staffName: h.staff.find((s) => s.id === a.staffId)?.fullName ?? '—',
      patientId: a.patientId,
      patientName: patient?.fullName ?? '—',
      patientCode: patient?.code ?? '',
      patientPhone: patient?.phone ?? null,
      whatsappConsent: patient?.whatsappConsent ?? false,
      serviceId: a.serviceId,
      serviceName: h.services.find((s) => s.id === a.serviceId)?.name ?? '—',
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      status: a.status,
      channel: a.channel,
      notes: a.notes,
      outsideSchedule: a.outsideSchedule,
      statusReason: a.statusReason,
      version: a.version,
    }
  }

  const context = () => {
    const h = host()
    return {
      staff: h.staff,
      services: h.services,
      branches: h.branches,
      patients: h.agenda.patients,
      schedules: h.agenda.schedules,
      timeOff: h.agenda.timeOff,
      appointments: h.agenda.appointments,
    }
  }

  function logEvent(
    appointmentId: string,
    event: AppointmentEventKind,
    fromStatus: AppointmentStatus | null,
    toStatus: AppointmentStatus | null,
    reason: string | null,
    details: Record<string, unknown> = {},
  ) {
    const a = ag()
    a.eventSeq += 1
    a.events.push({
      id: a.eventSeq,
      appointmentId,
      event,
      fromStatus,
      toStatus,
      reason,
      details,
      createdAt: new Date().toISOString(),
    })
  }

  /** Réplica de `_assert_appointment_available`. */
  function assertAvailable(q: Parameters<typeof appointmentIssues>[1], force: boolean): boolean {
    const issues = appointmentIssues(context(), q)
    const blocking = issues.filter((i) => i.blocking)
    if (blocking.length) {
      const overlap = blocking.find((i) => i.code === 'solapada')
      if (overlap && blocking.length === 1) throw new AppError('conflict', overlap.message)
      throw new AppError('invalid', blocking.map((i) => i.message).join(' '))
    }
    const warnings = issues.filter((i) => !i.blocking)
    if (warnings.length && !force) {
      throw new AppError(
        'needs_confirmation',
        `${warnings.map((i) => i.message).join(' ')} Confirme para agendar de todas formas.`,
      )
    }
    return warnings.length > 0
  }

  const mine = (a: { staffId: string }) => {
    const staffId = io.scope?.()
    return staffId === undefined || a.staffId === staffId
  }
  const assigned = (patientId: string) =>
    io.scope?.() === undefined ||
    ag().appointments.some((a) => a.patientId === patientId && a.status !== 'cancelada' && mine(a))
  const visiblePatients = () => ag().patients.filter((p) => assigned(p.id))

  /** Réplica del permiso que exigen las RPC y la RLS para escribir. */
  const need = (permission: Permission) => {
    // Sin sesión (pruebas unitarias del repositorio) no hay perfil que aplicar.
    if (io.actor?.().id && io.can && !io.can(permission)) {
      throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
    }
  }
  function lock(id: string, version: number): QaAppointment {
    const appt = ag().appointments.find((a) => a.id === id && mine(a))
    if (!appt) throw new AppError('not_found', 'No se encontró la cita.')
    if (appt.version !== version) {
      throw new AppError(
        'conflict',
        'La cita fue modificada en otro dispositivo. Se actualizó la agenda; revise y vuelva a intentar.',
      )
    }
    return appt
  }

  const patients: PatientsGateway = {
    async list() {
      await io.guard()
      return visiblePatients().sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'))
    },
    async search({ text, status, offset, limit }) {
      await io.guard()
      const all = visiblePatients()
        .filter((p) => (status === 'todos' ? true : p.isActive === (status === 'activos')))
        .filter((p) => patientMatches(p, text))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es') || a.id.localeCompare(b.id))
      return { rows: all.slice(offset, offset + limit), total: all.length }
    },
    async counts() {
      await io.guard()
      const list = visiblePatients()
      return {
        active: list.filter((p) => p.isActive).length,
        whatsapp: list.filter((p) => p.isActive && p.whatsappConsent).length,
        noPhone: list.filter((p) => p.isActive && !p.phone).length,
        inactive: list.filter((p) => !p.isActive).length,
      }
    },
    async get(id) {
      await io.guard()
      const p = visiblePatients().find((x) => x.id === id)
      if (!p) throw new AppError('not_found', 'No se encontró el registro solicitado.')
      return { ...p }
    },
    async save(id, input) {
      await io.guard()
      need('patients.write')
      const clean = validatePatient(input, io.today())
      const a = ag()
      if (clean.nationalId && a.patients.some((p) => p.nationalId === clean.nationalId && p.id !== id)) {
        throw new AppError('duplicate', 'Ya existe un registro con ese código o nombre.')
      }
      if (id) {
        const current = a.patients.find((p) => p.id === id)
        if (!current) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        Object.assign(current, clean)
      } else {
        a.patientSeq += 1
        id = randomId()
        a.patients.push({
          id,
          code: `P-${String(a.patientSeq).padStart(6, '0')}`,
          createdAt: new Date().toISOString(),
          ...clean,
        })
      }
      io.persist()
      return id
    },
    async appointments(patientId) {
      await io.guard()
      return ag()
        .appointments.filter((x) => x.patientId === patientId && mine(x))
        .sort((x, y) => y.startsAt.localeCompare(x.startsAt))
        .map(hydrate)
    },
    async notes(patientId) {
      await io.guard()
      if (io.can && !io.can('clinical.read')) {
        throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
      }
      return (ag().notes ?? [])
        .filter((n) => n.patientId === patientId && assigned(patientId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },
    async addNote(input) {
      await io.guard()
      if (io.can && !io.can('clinical.write')) {
        throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
      }
      const body = input.body.trim()
      if (body.length < 3 || body.length > 4000)
        throw new AppError('invalid', 'Escriba la nota (de 3 a 4000 caracteres).')
      if (!assigned(input.patientId)) {
        throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
      }
      if (
        input.appointmentId &&
        !ag().appointments.some((a) => a.id === input.appointmentId && a.patientId === input.patientId && mine(a))
      ) {
        throw new AppError('invalid', 'La cita vinculada no corresponde a este paciente.')
      }
      const list = (ag().notes ??= [])
      if (input.correctsId && !list.some((n) => n.id === input.correctsId && n.patientId === input.patientId)) {
        throw new AppError('invalid', 'La nota que se corrige no pertenece a este paciente.')
      }
      const id = `qa-nota-${list.length + 1}-${Date.now().toString(36)}`
      list.push({
        id,
        patientId: input.patientId,
        appointmentId: input.appointmentId ?? null,
        kind: input.kind,
        body,
        followUpOn: input.followUpOn ?? null,
        correctsId: input.correctsId ?? null,
        authorName: io.actor?.().name ?? 'Usuario',
        createdAt: new Date().toISOString(),
      })
      io.persist()
      return id
    },
  }

  const agenda: AgendaGateway = {
    async appointments(range) {
      await io.guard()
      return ag()
        .appointments.filter((x) => x.startsAt < range.to && x.endsAt > range.from && mine(x))
        .sort((x, y) => x.startsAt.localeCompare(y.startsAt))
        .map(hydrate)
    },
    async appointment(id) {
      await io.guard()
      const appt = ag().appointments.find((x) => x.id === id && mine(x))
      if (!appt) throw new AppError('not_found', 'No se encontró la cita.')
      return hydrate(appt)
    },
    async pendingCharges({ from, before, limit }) {
      await io.guard()
      const charged = host().chargedAppointmentIds?.() ?? new Set<string>()
      const all = ag()
        .appointments.filter(
          (x) =>
            x.status === 'finalizada' && x.startsAt >= from && x.startsAt < before && !charged.has(x.id) && mine(x),
        )
        .sort((x, y) => y.startsAt.localeCompare(x.startsAt) || x.id.localeCompare(y.id))
      return { rows: all.slice(0, limit).map(hydrate), total: all.length }
    },
    async events(appointmentId) {
      await io.guard()
      return ag().events.filter((e) => e.appointmentId === appointmentId)
    },
    async check(q) {
      await io.guard()
      return appointmentIssues(context(), q)
    },
    async schedule(input) {
      await io.guard()
      need('agenda.write')
      const a = ag()
      const existing = a.appointments.find((x) => x.requestId === input.requestId)
      if (existing) {
        // Réplica de `_appointment_for_request`: huella canónica de la solicitud original.
        const created = a.events.find((e) => e.appointmentId === existing.id && e.event === 'creada')?.details as
          | Record<string, unknown>
          | undefined
        const same = JSON.stringify(created?.request ?? null) === JSON.stringify(requestFingerprint(input))
        if (!same) {
          throw new AppError(
            'invalid',
            'El identificador de la solicitud ya se usó para otra cita con datos distintos.',
          )
        }
        return existing.id
      }
      if (new Date(input.startsAt).getTime() < Date.now() - PAST_TOLERANCE_MS) {
        throw new AppError('invalid', 'No se pueden agendar citas en el pasado.')
      }
      const service = host().services.find((s) => s.id === input.serviceId)
      const duration = input.durationMinutes ?? service?.durationMinutes ?? null
      if (duration === null) {
        throw new AppError(
          'invalid',
          'El servicio no tiene duración definida. Defínala en Servicios o indíquela para esta cita.',
        )
      }
      if (duration < 5 || duration > 600) throw new AppError('invalid', 'La duración debe estar entre 5 y 600 minutos.')
      const endsAt = addMinutes(input.startsAt, duration)
      const outside = assertAvailable(
        {
          staffId: input.staffId,
          branchId: input.branchId,
          serviceId: input.serviceId,
          patientId: input.patientId,
          startsAt: input.startsAt,
          endsAt,
        },
        input.force,
      )
      const appt: QaAppointment = {
        id: randomId(),
        branchId: input.branchId,
        staffId: input.staffId,
        patientId: input.patientId,
        serviceId: input.serviceId,
        startsAt: new Date(input.startsAt).toISOString(),
        endsAt,
        status: 'programada',
        channel: input.channel,
        notes: input.notes,
        outsideSchedule: outside,
        statusReason: null,
        version: 1,
        requestId: input.requestId,
      }
      a.appointments.push(appt)
      logEvent(appt.id, 'creada', null, 'programada', null, {
        starts_at: appt.startsAt,
        ends_at: appt.endsAt,
        staff_id: appt.staffId,
        branch_id: appt.branchId,
        service_id: appt.serviceId,
        outside_schedule: outside,
        request: requestFingerprint(input),
      })
      syncReminders(a, appt)
      io.persist()
      return appt.id
    },
    async reschedule(id, version, input) {
      await io.guard()
      need('agenda.write')
      const appt = lock(id, version)
      if (!ACTIVE_FOR_REMINDERS.includes(appt.status)) {
        throw new AppError('invalid', 'Solo se reprograman citas programadas o confirmadas.')
      }
      if (new Date(input.startsAt).getTime() < Date.now() - PAST_TOLERANCE_MS) {
        throw new AppError('invalid', 'No se puede reprogramar a una fecha pasada.')
      }
      if (input.durationMinutes < 5 || input.durationMinutes > 600) {
        throw new AppError('invalid', 'La duración debe estar entre 5 y 600 minutos.')
      }
      const endsAt = addMinutes(input.startsAt, input.durationMinutes)
      const outside = assertAvailable(
        {
          staffId: input.staffId,
          branchId: input.branchId,
          serviceId: appt.serviceId,
          patientId: appt.patientId,
          startsAt: input.startsAt,
          endsAt,
          excludeId: id,
        },
        input.force,
      )
      const before = {
        starts_at: appt.startsAt,
        ends_at: appt.endsAt,
        staff_id: appt.staffId,
        branch_id: appt.branchId,
      }
      const fromStatus = appt.status
      const previousStart = appt.startsAt
      Object.assign(appt, {
        startsAt: new Date(input.startsAt).toISOString(),
        endsAt,
        staffId: input.staffId,
        branchId: input.branchId,
        status: 'programada',
        outsideSchedule: outside,
        statusReason: input.reason,
        version: appt.version + 1,
      })
      logEvent(id, 'reprogramada', fromStatus, 'programada', input.reason, {
        from: before,
        to: { starts_at: appt.startsAt, ends_at: appt.endsAt, staff_id: appt.staffId, branch_id: appt.branchId },
      })
      syncReminders(ag(), appt, previousStart)
      io.persist()
      return appt.version
    },
    async setStatus(id, version, status, reason) {
      await io.guard()
      const appt = lock(id, version)
      const blocker = transitionBlocker(appt, status)
      if (blocker) throw new AppError('invalid', blocker)
      const trimmed = reason?.trim() || null
      if (status === 'cancelada' && !trimmed) throw new AppError('invalid', 'Indique el motivo de la cancelación.')
      const fromStatus = appt.status
      appt.status = status
      appt.statusReason = trimmed
      appt.version += 1
      const eventName: Record<string, AppointmentEventKind> = {
        confirmada: 'confirmada',
        en_atencion: 'iniciada',
        finalizada: 'finalizada',
        cancelada: 'cancelada',
        no_asistio: 'no_asistio',
      }
      logEvent(id, eventName[status] ?? 'editada', fromStatus, status, trimmed)
      syncReminders(ag(), appt, null)
      io.persist()
      return appt.version
    },
    async updateDetails(id, version, channel, notes) {
      await io.guard()
      need('agenda.write')
      const appt = lock(id, version)
      if (!ACTIVE_FOR_REMINDERS.includes(appt.status) && appt.status !== 'en_atencion') {
        throw new AppError('invalid', 'La cita está cerrada y no se modifica.')
      }
      appt.channel = channel
      appt.notes = notes
      appt.version += 1
      logEvent(id, 'editada', appt.status, appt.status, null, { channel })
      io.persist()
      return appt.version
    },
    async schedules() {
      await io.guard()
      return ag()
        .schedules.filter(mine)
        .sort(
          (x, y) =>
            x.staffId.localeCompare(y.staffId) || x.weekday - y.weekday || x.startTime.localeCompare(y.startTime),
        )
    },
    async saveSchedule(id, input) {
      await io.guard()
      if (input.endTime <= input.startTime) {
        throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
      }
      if (
        (input.breakStart === null) !== (input.breakEnd === null) ||
        (input.breakStart &&
          input.breakEnd &&
          (input.breakStart < input.startTime || input.breakEnd > input.endTime || input.breakEnd <= input.breakStart))
      ) {
        throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
      }
      const a = ag()
      const clash = a.schedules.some(
        (s) =>
          s.id !== id &&
          s.staffId === input.staffId &&
          s.weekday === input.weekday &&
          s.startTime < input.endTime &&
          input.startTime < s.endTime,
      )
      if (clash) {
        throw new AppError('conflict', 'El horario se superpone con otro registro. Actualice y elija otro horario.')
      }
      if (id) {
        const row = a.schedules.find((s) => s.id === id)
        if (!row) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        Object.assign(row, input)
      } else {
        id = randomId()
        a.schedules.push({ id, ...input })
      }
      io.persist()
      return id
    },
    async removeSchedule(id) {
      await io.guard()
      const a = ag()
      a.schedules = a.schedules.filter((s) => s.id !== id)
      io.persist()
    },
    async timeOff(range) {
      await io.guard()
      return ag()
        .timeOff.filter((t) => mine(t) && (!range || (t.startsAt < range.to && t.endsAt > range.from)))
        .sort((x, y) => x.startsAt.localeCompare(y.startsAt))
    },
    async saveTimeOff(id, input) {
      await io.guard()
      if (input.endsAt <= input.startsAt)
        throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
      const a = ag()
      if (id) {
        const row = a.timeOff.find((t) => t.id === id)
        if (!row) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        Object.assign(row, input)
      } else {
        id = randomId()
        a.timeOff.push({ id, ...input })
      }
      io.persist()
      return id
    },
    async removeTimeOff(id) {
      await io.guard()
      const a = ag()
      a.timeOff = a.timeOff.filter((t) => t.id !== id)
      io.persist()
    },
    async reminders(range) {
      await io.guard()
      const a = ag()
      return a.reminders
        .filter((r) => r.status !== 'anulado' && r.dueAt >= range.from && r.dueAt < range.to)
        .sort((x, y) => x.dueAt.localeCompare(y.dueAt))
        .flatMap((r) => {
          const appt = a.appointments.find((x) => x.id === r.appointmentId)
          return appt && mine(appt)
            ? [
                {
                  id: r.id,
                  appointmentId: r.appointmentId,
                  offsetMinutes: r.offsetMinutes,
                  dueAt: r.dueAt,
                  status: r.status,
                  channel: r.channel,
                  handledAt: r.handledAt,
                  appointment: hydrate(appt),
                },
              ]
            : []
        })
    },
    async setReminderStatus(id, status, channel) {
      await io.guard()
      need('agenda.write')
      const r = ag().reminders.find((x) => x.id === id)
      if (!r) throw new AppError('not_found', 'No se encontró el registro solicitado.')
      if (r.status !== 'pendiente') throw new AppError('conflict', 'El recordatorio ya fue atendido o anulado.')
      r.status = status
      r.channel = channel
      r.handledAt = new Date().toISOString()
      io.persist()
    },
    async reminderSettings() {
      await io.guard()
      return { ...ag().reminderSettings, offsetsMinutes: [...ag().reminderSettings.offsetsMinutes] }
    },
    async updateReminderSettings(input) {
      await io.guard()
      if (
        input.offsetsMinutes.length > 5 ||
        input.offsetsMinutes.some((m) => !Number.isInteger(m) || m < 1 || m > 20160) ||
        input.whatsappTemplate.length < 10 ||
        input.whatsappTemplate.length > 1000 ||
        !/^[0-9]{1,4}$/.test(input.countryCode)
      ) {
        throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
      }
      const previous = { ...ag().reminderSettings }
      ag().reminderSettings = { ...input, offsetsMinutes: [...new Set(input.offsetsMinutes)].sort((x, y) => y - x) }
      resyncRemindersOnSettings(ag(), previous)
      io.persist()
      return { ...ag().reminderSettings }
    },
  }

  return { patients, agenda }
}

/**
 * Agenda demo con datos FICTICIOS relativos a la fecha actual, para que la demostración
 * siempre muestre citas de hoy, de días anteriores y próximas.
 */
export function seedDemoAgenda(today: string, multi = false): QaAgendaState {
  const agenda = emptyAgenda()
  const patientNames: [string, string | null, boolean][] = [
    ['Paciente Demo Uno', '8888-0001', true],
    ['Paciente Demo Dos', '8888-0002', true],
    ['Paciente Demo Tres', '8888-0003', false],
    ['Paciente Demo Cuatro', null, false],
    ['Paciente Demo Cinco', '8888-0005', true],
    ['Paciente Demo Seis (inactivo)', '8888-0006', false],
  ]
  agenda.patients = patientNames.map(([fullName, phone, consent], i) => ({
    id: `qa-pt${i + 1}`,
    code: `P-${String(i + 1).padStart(6, '0')}`,
    fullName,
    phone,
    phoneAlt: null,
    email: null,
    nationalId: null,
    birthDate: null,
    address: null,
    notes: i === 0 ? 'Observación administrativa ficticia.' : null,
    whatsappConsent: consent,
    isActive: i !== 5,
    createdAt: new Date().toISOString(),
  }))
  agenda.patientSeq = patientNames.length

  const blocks: ScheduleBlock[] = []
  for (let weekday = 1; weekday <= 5; weekday++) {
    blocks.push({
      id: `qa-h1-${weekday}`,
      staffId: 'qa-s1',
      branchId: 'qa-b1',
      weekday,
      startTime: '08:00',
      endTime: '17:00',
      breakStart: '12:00',
      breakEnd: '13:00',
    })
    blocks.push({
      id: `qa-h2-${weekday}`,
      staffId: 'qa-s2',
      branchId: multi && weekday === 3 ? 'qa-b2' : 'qa-b1',
      weekday,
      startTime: '09:00',
      endTime: '18:00',
      breakStart: '13:00',
      breakEnd: '14:00',
    })
  }
  blocks.push({
    id: 'qa-h1-6',
    staffId: 'qa-s1',
    branchId: 'qa-b1',
    weekday: 6,
    startTime: '08:00',
    endTime: '12:00',
    breakStart: null,
    breakEnd: null,
  })
  // Domingo con jornada corta: la demostración siempre tiene horario disponible.
  for (const staffId of ['qa-s1', 'qa-s2']) {
    blocks.push({
      id: `qa-h-${staffId}-7`,
      staffId,
      branchId: 'qa-b1',
      weekday: 7,
      startTime: '08:00',
      endTime: '16:00',
      breakStart: '12:00',
      breakEnd: '12:30',
    })
  }
  agenda.schedules = blocks

  const tomorrow = addDays(today, 1)
  agenda.timeOff = [
    {
      id: 'qa-to1',
      staffId: 'qa-s2',
      startsAt: clinicInstant(tomorrow, '14:00'),
      endsAt: clinicInstant(tomorrow, '18:00'),
      kind: 'permiso',
      notes: 'Permiso ficticio de demostración.',
    },
  ]

  const mk = (
    n: number,
    dateKey: string,
    time: string,
    minutes: number,
    staffId: string,
    patientId: string,
    status: AppointmentStatus,
    extra: Partial<QaAppointment> = {},
  ): QaAppointment => {
    const startsAt = clinicInstant(dateKey, time)
    return {
      id: `qa-c${n}`,
      branchId: 'qa-b1',
      staffId,
      patientId,
      serviceId: 'qa-sv1',
      startsAt,
      endsAt: addMinutes(startsAt, minutes),
      status,
      channel: 'telefono',
      notes: null,
      outsideSchedule: false,
      statusReason: null,
      version: 1,
      requestId: null,
      ...extra,
    }
  }
  const yesterday = addDays(today, -1)
  agenda.appointments = [
    mk(1, yesterday, '09:00', 45, 'qa-s1', 'qa-pt1', 'finalizada'),
    mk(2, yesterday, '10:00', 45, 'qa-s2', 'qa-pt2', 'no_asistio'),
    mk(3, yesterday, '11:00', 45, 'qa-s1', 'qa-pt3', 'cancelada', { statusReason: 'Motivo ficticio de cancelación.' }),
    mk(4, today, '09:00', 45, 'qa-s1', 'qa-pt1', 'confirmada', { channel: 'whatsapp' }),
    mk(5, today, '10:00', 45, 'qa-s2', 'qa-pt2', 'programada'),
    mk(6, today, '15:00', 45, 'qa-s1', 'qa-pt5', 'programada'),
    mk(7, tomorrow, '09:30', 45, 'qa-s1', 'qa-pt3', 'programada', { channel: 'presencial' }),
    mk(8, tomorrow, '11:00', 45, 'qa-s2', 'qa-pt4', 'confirmada'),
  ]
  for (const appt of agenda.appointments) {
    agenda.eventSeq += 1
    agenda.events.push({
      id: agenda.eventSeq,
      appointmentId: appt.id,
      event: 'creada',
      fromStatus: null,
      toStatus: 'programada',
      reason: null,
      details: {},
      createdAt: new Date(new Date(appt.startsAt).getTime() - 3 * 86_400_000).toISOString(),
    })
    if (appt.status !== 'programada') {
      const kinds: Record<string, AppointmentEventKind> = {
        confirmada: 'confirmada',
        finalizada: 'finalizada',
        no_asistio: 'no_asistio',
        cancelada: 'cancelada',
      }
      agenda.eventSeq += 1
      agenda.events.push({
        id: agenda.eventSeq,
        appointmentId: appt.id,
        event: kinds[appt.status] ?? 'editada',
        fromStatus: 'programada',
        toStatus: appt.status,
        reason: appt.statusReason,
        details: {},
        createdAt: new Date(new Date(appt.startsAt).getTime() - 86_400_000).toISOString(),
      })
    }
  }
  // Recordatorios: los de las citas futuras (incluye vencidos de hoy pendientes, para la demo).
  let n = 0
  for (const appt of agenda.appointments.filter((a) => ACTIVE_FOR_REMINDERS.includes(a.status))) {
    for (const offset of agenda.reminderSettings.offsetsMinutes) {
      n += 1
      const due = new Date(new Date(appt.startsAt).getTime() - offset * 60_000).toISOString()
      agenda.reminders.push({
        id: `qa-rm${n}`,
        appointmentId: appt.id,
        offsetMinutes: offset,
        forStartsAt: appt.startsAt,
        dueAt: due,
        status: 'pendiente',
        channel: null,
        handledAt: null,
      })
    }
  }
  return agenda
}
