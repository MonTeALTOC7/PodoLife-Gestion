import type { PatientNote } from '@/types/access'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  Appointment,
  AppointmentEvent,
  Patient,
  PatientInput,
  Reminder,
  ReminderSettings,
  ScheduleBlock,
  ScheduleBlockInput,
  TimeOff,
  TimeOffInput,
} from '@/types/domain'
import { normalizeSearch } from '@/lib/format'
import { AppError, toAppError } from './errors'
import type { AgendaGateway, PatientsGateway } from './gateway'

type Row = Record<string, unknown>

/**
 * Tamaño de página de las lecturas. PostgREST corta cada respuesta en `max_rows` (1000): toda lista
 * que pueda crecer se lee por páginas con orden estable (con `id` como desempate) hasta agotarla.
 */
export const DEFAULT_PAGE_SIZE = 1000

interface Pageable {
  range(from: number, to: number): PromiseLike<{ data: Row[] | null; error: unknown }>
}

/** Lee todas las páginas de una consulta ordenada de forma estable. */
export async function fetchAll(build: () => Pageable, pageSize = DEFAULT_PAGE_SIZE): Promise<Row[]> {
  const out: Row[] = []
  for (let from = 0; ; from += pageSize) {
    let result: { data: Row[] | null; error: unknown }
    try {
      result = await build().range(from, from + pageSize - 1)
    } catch (error) {
      throw toAppError(error)
    }
    if (result.error) throw toAppError(result.error)
    const page = result.data ?? []
    out.push(...page)
    if (page.length < pageSize) return out
  }
}

/** Escapa los comodines de LIKE en un texto del usuario. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)

async function run<T>(promise: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  let result: { data: T | null; error: unknown }
  try {
    result = await promise
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  if (result.data === null) throw new AppError('not_found', 'No se encontró el registro solicitado.')
  return result.data
}

/** RPC que puede devolver null/void legítimamente. */
async function call(promise: PromiseLike<{ data: unknown; error: unknown }>): Promise<unknown> {
  let result: { data: unknown; error: unknown }
  try {
    result = await promise
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  return result.data
}

async function removeRow(client: SupabaseClient, table: string, id: string) {
  const result = await client.from(table).delete({ count: 'exact' }).eq('id', id)
  if (result.error) throw toAppError(result.error)
  if (result.count === 0) throw new AppError('not_found', 'No se encontró el registro a eliminar.')
}

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))
const hhmm = (v: unknown) => (v === null || v === undefined ? null : String(v).slice(0, 5))

export const patientFromRow = (r: Row): Patient => ({
  id: r.id as string,
  code: r.code as string,
  fullName: r.full_name as string,
  phone: str(r.phone),
  phoneAlt: str(r.phone_alt),
  email: str(r.email),
  nationalId: str(r.national_id),
  birthDate: str(r.birth_date),
  address: str(r.address),
  notes: str(r.notes),
  whatsappConsent: r.whatsapp_consent as boolean,
  isActive: r.is_active as boolean,
  createdAt: r.created_at as string,
})

const patientToRow = (i: PatientInput): Row => ({
  full_name: i.fullName,
  phone: i.phone,
  phone_alt: i.phoneAlt,
  email: i.email,
  national_id: i.nationalId,
  birth_date: i.birthDate,
  address: i.address,
  notes: i.notes,
  whatsapp_consent: i.whatsappConsent,
  is_active: i.isActive,
})

export const APPOINTMENT_SELECT =
  '*, branches(name), staff_members(full_name), services(name), patients(full_name, code, phone, whatsapp_consent)'

export const appointmentFromRow = (r: Row): Appointment => {
  const patient = (r.patients as Row | null) ?? {}
  return {
    id: r.id as string,
    branchId: r.branch_id as string,
    branchName: ((r.branches as Row | null)?.name as string) ?? '—',
    staffId: r.staff_id as string,
    staffName: ((r.staff_members as Row | null)?.full_name as string) ?? '—',
    patientId: r.patient_id as string,
    patientName: (patient.full_name as string) ?? '—',
    patientCode: (patient.code as string) ?? '',
    patientPhone: str(patient.phone),
    whatsappConsent: (patient.whatsapp_consent as boolean) ?? false,
    serviceId: r.service_id as string,
    serviceName: ((r.services as Row | null)?.name as string) ?? '—',
    startsAt: new Date(r.starts_at as string).toISOString(),
    endsAt: new Date(r.ends_at as string).toISOString(),
    status: r.status as Appointment['status'],
    channel: r.channel as Appointment['channel'],
    notes: str(r.notes),
    outsideSchedule: r.outside_schedule as boolean,
    statusReason: str(r.status_reason),
    version: r.version as number,
  }
}

const scheduleFromRow = (r: Row): ScheduleBlock => ({
  id: r.id as string,
  staffId: r.staff_id as string,
  branchId: r.branch_id as string,
  weekday: r.weekday as number,
  startTime: hhmm(r.start_time) ?? '00:00',
  endTime: hhmm(r.end_time) ?? '00:00',
  breakStart: hhmm(r.break_start),
  breakEnd: hhmm(r.break_end),
})

const scheduleToRow = (i: ScheduleBlockInput): Row => ({
  staff_id: i.staffId,
  branch_id: i.branchId,
  weekday: i.weekday,
  start_time: i.startTime,
  end_time: i.endTime,
  break_start: i.breakStart,
  break_end: i.breakEnd,
})

const timeOffFromRow = (r: Row): TimeOff => ({
  id: r.id as string,
  staffId: r.staff_id as string,
  startsAt: new Date(r.starts_at as string).toISOString(),
  endsAt: new Date(r.ends_at as string).toISOString(),
  kind: r.kind as TimeOff['kind'],
  notes: str(r.notes),
})

const timeOffToRow = (i: TimeOffInput): Row => ({
  staff_id: i.staffId,
  starts_at: i.startsAt,
  ends_at: i.endsAt,
  kind: i.kind,
  notes: i.notes,
})

const settingsFromRow = (r: Row): ReminderSettings => ({
  enabled: r.enabled as boolean,
  offsetsMinutes: ((r.offsets_minutes as number[]) ?? []).map(Number),
  whatsappTemplate: r.whatsapp_template as string,
  countryCode: r.country_code as string,
})

async function save(client: SupabaseClient, table: string, id: string | null, row: Row): Promise<string> {
  const query = id
    ? client.from(table).update(row).eq('id', id).select('id').single()
    : client.from(table).insert(row).select('id').single()
  return ((await run<Row>(query)).id as string) ?? ''
}

export function createSupabasePatients(client: SupabaseClient, pageSize = DEFAULT_PAGE_SIZE): PatientsGateway {
  return {
    async list() {
      const rows = await fetchAll(() => client.from('patients').select('*').order('full_name').order('id'), pageSize)
      return rows.map(patientFromRow)
    },
    async search({ text, status, offset, limit }) {
      // Búsqueda en el servidor sobre `search_text` (normalizado por el mismo criterio que el cliente).
      let query = client.from('patients').select('*', { count: 'exact' })
      for (const token of normalizeSearch(text).split(' ').filter(Boolean)) {
        query = query.ilike('search_text', `%${likeEscape(token)}%`)
      }
      if (status === 'activos') query = query.eq('is_active', true)
      if (status === 'inactivos') query = query.eq('is_active', false)
      const result = await query
        .order('full_name')
        .order('id')
        .range(offset, offset + limit - 1)
      if (result.error) throw toAppError(result.error)
      return { rows: (result.data ?? []).map(patientFromRow), total: result.count ?? 0 }
    },
    async counts() {
      const count = async (filter: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
        const result = await filter(base())
        if (result.error) throw toAppError(result.error)
        return result.count ?? 0
      }
      const base = () => client.from('patients').select('id', { count: 'exact', head: true })
      const [active, whatsapp, noPhone, inactive] = await Promise.all([
        count((q) => q.eq('is_active', true)),
        count((q) => q.eq('is_active', true).eq('whatsapp_consent', true)),
        count((q) => q.eq('is_active', true).is('phone', null)),
        count((q) => q.eq('is_active', false)),
      ])
      return { active, whatsapp, noPhone, inactive }
    },
    async get(id) {
      return patientFromRow(await run<Row>(client.from('patients').select('*').eq('id', id).single()))
    },
    async save(id, input) {
      return save(client, 'patients', id, patientToRow(input))
    },
    async appointments(patientId) {
      const rows = await fetchAll(
        () =>
          client
            .from('appointments')
            .select(APPOINTMENT_SELECT)
            .eq('patient_id', patientId)
            .order('starts_at', { ascending: false })
            .order('id'),
        pageSize,
      )
      return rows.map(appointmentFromRow)
    },
    async notes(patientId) {
      const rows = await fetchAll(
        () =>
          client
            .from('patient_visit_notes')
            .select('*')
            .eq('patient_id', patientId)
            .order('created_at', { ascending: false })
            .order('id'),
        pageSize,
      )
      return rows.map(
        (r): PatientNote => ({
          id: String(r.id),
          patientId: String(r.patient_id),
          appointmentId: str(r.appointment_id),
          kind: r.kind as PatientNote['kind'],
          body: String(r.body),
          followUpOn: str(r.follow_up_on),
          correctsId: str(r.corrects_id),
          authorName: String(r.author_name),
          createdAt: String(r.created_at),
        }),
      )
    },
    async addNote(input) {
      const { data: userData } = await client.auth.getUser()
      const id = await run<{ id: string }>(
        client
          .from('patient_visit_notes')
          .insert({
            patient_id: input.patientId,
            appointment_id: input.appointmentId ?? null,
            kind: input.kind,
            body: input.body,
            follow_up_on: input.followUpOn ?? null,
            corrects_id: input.correctsId ?? null,
            author_id: userData.user?.id,
          })
          .select('id')
          .single(),
      )
      return id.id
    },
  }
}

export function createSupabaseAgenda(client: SupabaseClient, pageSize = DEFAULT_PAGE_SIZE): AgendaGateway {
  return {
    async appointments(range) {
      const rows = await fetchAll(
        () =>
          client
            .from('appointments')
            .select(APPOINTMENT_SELECT)
            .lt('starts_at', range.to)
            .gt('ends_at', range.from)
            .order('starts_at')
            .order('id'),
        pageSize,
      )
      return rows.map(appointmentFromRow)
    },
    async appointment(id) {
      return appointmentFromRow(
        await run<Row>(client.from('appointments').select(APPOINTMENT_SELECT).eq('id', id).single()),
      )
    },
    async pendingCharges({ from, before, limit }) {
      // Anti-unión en el servidor: la venta confirmada se busca por el índice único parcial
      // `sales_appointment_once`; las citas, por `appointments_starts_idx`. Filas y rango acotados.
      let result
      try {
        result = await client
          .from('appointments')
          .select(`${APPOINTMENT_SELECT}, sales!left(id)`, { count: 'exact' })
          .eq('status', 'finalizada')
          .gte('starts_at', from)
          .lt('starts_at', before)
          .eq('sales.status', 'confirmada')
          .is('sales', null)
          .order('starts_at', { ascending: false })
          .order('id')
          .limit(limit)
      } catch (error) {
        throw toAppError(error)
      }
      if (result.error) throw toAppError(result.error)
      return { rows: ((result.data ?? []) as Row[]).map(appointmentFromRow), total: result.count ?? 0 }
    },
    async events(appointmentId) {
      const rows = await fetchAll(
        () =>
          client
            .from('appointment_events')
            .select('id, appointment_id, event, from_status, to_status, reason, details, created_at')
            .eq('appointment_id', appointmentId)
            .order('id'),
        pageSize,
      )
      return rows.map(
        (r): AppointmentEvent => ({
          id: Number(r.id),
          appointmentId: r.appointment_id as string,
          event: r.event as AppointmentEvent['event'],
          fromStatus: (r.from_status as AppointmentEvent['fromStatus']) ?? null,
          toStatus: (r.to_status as AppointmentEvent['toStatus']) ?? null,
          reason: str(r.reason),
          details: (r.details as Record<string, unknown>) ?? {},
          createdAt: r.created_at as string,
        }),
      )
    },
    async check(q) {
      const rows = (await call(
        client.rpc('appointment_issues', {
          p_staff_id: q.staffId,
          p_branch_id: q.branchId,
          p_service_id: q.serviceId,
          p_patient_id: q.patientId,
          p_starts_at: q.startsAt,
          p_ends_at: q.endsAt,
          p_exclude_id: q.excludeId ?? null,
        }),
      )) as Row[] | null
      return (rows ?? []).map((r) => ({
        code: r.code as string,
        message: r.message as string,
        blocking: r.blocking as boolean,
      }))
    },
    async schedule(input) {
      const id = await call(
        client.rpc('schedule_appointment', {
          p_patient_id: input.patientId,
          p_service_id: input.serviceId,
          p_staff_id: input.staffId,
          p_branch_id: input.branchId,
          p_starts_at: input.startsAt,
          p_duration_minutes: input.durationMinutes,
          p_channel: input.channel,
          p_notes: input.notes,
          p_force: input.force,
          p_request_id: input.requestId,
        }),
      )
      return id as string
    },
    async reschedule(id, version, input) {
      return Number(
        await call(
          client.rpc('reschedule_appointment', {
            p_id: id,
            p_expected_version: version,
            p_starts_at: input.startsAt,
            p_staff_id: input.staffId,
            p_branch_id: input.branchId,
            p_duration_minutes: input.durationMinutes,
            p_reason: input.reason,
            p_force: input.force,
          }),
        ),
      )
    },
    async setStatus(id, version, status, reason) {
      return Number(
        await call(
          client.rpc('set_appointment_status', {
            p_id: id,
            p_expected_version: version,
            p_status: status,
            p_reason: reason,
          }),
        ),
      )
    },
    async updateDetails(id, version, channel, notes) {
      return Number(
        await call(
          client.rpc('update_appointment_details', {
            p_id: id,
            p_expected_version: version,
            p_channel: channel,
            p_notes: notes,
          }),
        ),
      )
    },
    async schedules() {
      const rows = await fetchAll(
        () =>
          client.from('staff_schedules').select('*').order('staff_id').order('weekday').order('start_time').order('id'),
        pageSize,
      )
      return rows.map(scheduleFromRow)
    },
    async saveSchedule(id, input) {
      return save(client, 'staff_schedules', id, scheduleToRow(input))
    },
    async removeSchedule(id) {
      await removeRow(client, 'staff_schedules', id)
    },
    async timeOff(range) {
      const build = () => {
        const query = client.from('staff_time_off').select('*')
        return (range ? query.lt('starts_at', range.to).gt('ends_at', range.from) : query)
          .order('starts_at')
          .order('id')
      }
      return (await fetchAll(build, pageSize)).map(timeOffFromRow)
    },
    async saveTimeOff(id, input) {
      return save(client, 'staff_time_off', id, timeOffToRow(input))
    },
    async removeTimeOff(id) {
      await removeRow(client, 'staff_time_off', id)
    },
    async reminders(range) {
      const rows = await fetchAll(
        () =>
          client
            .from('appointment_reminders')
            .select(
              `id, appointment_id, offset_minutes, due_at, status, channel, handled_at, appointments(${APPOINTMENT_SELECT})`,
            )
            .neq('status', 'anulado')
            .gte('due_at', range.from)
            .lt('due_at', range.to)
            .order('due_at')
            .order('id'),
        pageSize,
      )
      return rows
        .filter((r) => r.appointments)
        .map(
          (r): Reminder => ({
            id: r.id as string,
            appointmentId: r.appointment_id as string,
            offsetMinutes: r.offset_minutes as number,
            dueAt: new Date(r.due_at as string).toISOString(),
            status: r.status as Reminder['status'],
            channel: (r.channel as Reminder['channel']) ?? null,
            handledAt: str(r.handled_at),
            appointment: appointmentFromRow(r.appointments as Row),
          }),
        )
    },
    async setReminderStatus(id, status, channel) {
      await call(client.rpc('set_reminder_status', { p_id: id, p_status: status, p_channel: channel }))
    },
    async reminderSettings() {
      return settingsFromRow(await run<Row>(client.from('reminder_settings').select('*').eq('id', 1).single()))
    },
    async updateReminderSettings(input) {
      const row = await run<Row>(
        client
          .from('reminder_settings')
          .update({
            enabled: input.enabled,
            offsets_minutes: input.offsetsMinutes,
            whatsapp_template: input.whatsappTemplate,
            country_code: input.countryCode,
          })
          .eq('id', 1)
          .select('*')
          .single(),
      )
      return settingsFromRow(row)
    },
  }
}
