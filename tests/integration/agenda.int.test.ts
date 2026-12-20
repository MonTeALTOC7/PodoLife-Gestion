/**
 * Integración de la fase 2 con la pila LOCAL de Supabase: pacientes, agenda, prevención de
 * solapamientos entre dispositivos concurrentes, versiones, eventos inmutables y recordatorios.
 * Autosuficiente: crea su propio administrador y aplica la carga FICTICIA (idempotente).
 */
import { createClient } from '@supabase/supabase-js'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toAppError } from '@/data/errors'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicInstant, weekdayOfKey } from '@/lib/clinic-time'
import { addDays, clinicDateKey } from '@/lib/format'
import type { PatientInput, ScheduleAppointmentInput } from '@/types/domain'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'
import { request, resolveTarget } from '../../scripts/supabase/target.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const password = () => `Prueba-${randomBytes(8).toString('hex')}1`
const admin = { email: 'agenda@local.podolife.test', password: password() }
const config = { url: URL_LOCAL, publishableKey: PUBLISHABLE }

let a: DataGateway // dispositivo A
let b: DataGateway // dispositivo B (misma cuenta, otra sesión)
let branchId: string
let staffId: string
let serviceId: string
let patientIds: string[] = []
let day: string // un lunes a más de una semana

const patient = (n: number): PatientInput => ({
  fullName: `Paciente Integración ${n}`,
  phone: `8888000${n}`,
  phoneAlt: null,
  email: null,
  nationalId: null,
  birthDate: null,
  address: null,
  notes: null,
  whatsappConsent: true,
  isActive: true,
})

const input = (over: Partial<ScheduleAppointmentInput> = {}): ScheduleAppointmentInput => ({
  patientId: patientIds[0]!,
  serviceId,
  staffId,
  branchId,
  startsAt: clinicInstant(day, '10:00'),
  durationMinutes: null,
  channel: 'telefono',
  notes: null,
  force: false,
  requestId: randomUUID(),
  ...over,
})

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p
    return 'ok'
  } catch (error) {
    return toAppError(error).kind
  }
}

beforeAll(async () => {
  await ensureAdmin('local', admin)
  a = createSupabaseGateway(config)
  b = createSupabaseGateway(config)
  await a.auth.signIn(admin.email, admin.password)
  await b.auth.signIn(admin.email, admin.password)

  const branches = await a.branches.list()
  branchId =
    branches.find((x) => x.isActive)?.id ??
    (await a.branches.create({ code: 'INT', name: 'Sucursal Integración', address: null, phone: null, isActive: true }))
      .id
  // Entidades propias de la prueba: no se tocan los catálogos cargados (ni sus pendientes).
  staffId = await a.catalog.saveStaff(null, {
    fullName: 'Técnico Integración Agenda',
    roleTitle: 'Podólogo',
    isTechnician: true,
    isActive: true,
  })
  serviceId = await a.catalog.saveService(null, {
    name: 'Servicio Integración Agenda',
    durationMinutes: 45,
    isActive: true,
  })
  await a.catalog.setServiceStaff(serviceId, [staffId])

  let d = addDays(clinicDateKey(), 8)
  while (weekdayOfKey(d) !== 1) d = addDays(d, 1)
  day = d
  await a.agenda.saveSchedule(null, {
    staffId,
    branchId,
    weekday: 1,
    startTime: '08:00',
    endTime: '17:00',
    breakStart: '12:00',
    breakEnd: '13:00',
  })
  patientIds = [await a.patients.save(null, patient(1)), await a.patients.save(null, patient(2))]
})

afterAll(async () => {
  await a?.auth.signOut().catch(() => undefined)
  await b?.auth.signOut().catch(() => undefined)
})

describe('pacientes', () => {
  it('asigna código, busca y edita', async () => {
    const list = await a.patients.list()
    const p = list.find((x) => x.id === patientIds[0])!
    expect(p.code).toMatch(/\S/)
    await a.patients.save(p.id, { ...patient(1), notes: 'Alergia ficticia' })
    expect((await a.patients.get(p.id))?.notes).toBe('Alergia ficticia')
  })
})

describe('agenda: concurrencia entre dispositivos', () => {
  it('dos reservas simultáneas del mismo técnico y hora: solo una se guarda', async () => {
    const at = clinicInstant(day, '09:00')
    const results = await Promise.all([
      kindOf(a.agenda.schedule(input({ startsAt: at, patientId: patientIds[0]! }))),
      kindOf(b.agenda.schedule(input({ startsAt: at, patientId: patientIds[1]! }))),
    ])
    // Según el orden de llegada, la segunda la detiene la validación previa («invalid») o la
    // restricción de exclusión de PostgreSQL (23P01 → «conflict»); nunca se guardan ambas.
    expect(results.filter((r) => r === 'ok')).toHaveLength(1)
    expect(['conflict', 'invalid']).toContain(results.find((r) => r !== 'ok'))
    const booked = (await a.agenda.appointments({ from: at, to: clinicInstant(day, '10:00') })).filter(
      (x) => x.staffId === staffId,
    )
    expect(booked).toHaveLength(1)
  })

  it('ráfaga de 6 solicitudes solapadas: exactamente una', async () => {
    const tasks = Array.from({ length: 6 }, (_, i) =>
      kindOf(
        (i % 2 ? b : a).agenda.schedule(
          input({ startsAt: clinicInstant(day, `14:${String(i * 5).padStart(2, '0')}`) }),
        ),
      ),
    )
    const results = await Promise.all(tasks)
    expect(results.filter((r) => r === 'ok')).toHaveLength(1)
    expect(results.filter((r) => r !== 'ok').every((r) => r === 'conflict' || r === 'invalid')).toBe(true)
  })

  it('8 rondas de 4 reservas simultáneas: una por ronda y ningún solapamiento', async () => {
    const next = addDays(day, 7)
    let raced = 0
    for (let round = 0; round < 8; round++) {
      const at = clinicInstant(next, `${String(8 + round).padStart(2, '0')}:00`)
      const results = await Promise.all(
        [a, b, a, b].map((g, i) =>
          kindOf(g.agenda.schedule(input({ startsAt: at, patientId: patientIds[i % 2]!, force: true }))),
        ),
      )
      expect(
        results.filter((r) => r === 'ok'),
        `ronda ${round}`,
      ).toHaveLength(1)
      raced += results.filter((r) => r === 'conflict').length
    }
    const day2 = (
      await a.agenda.appointments({ from: clinicInstant(next, '00:00'), to: clinicInstant(addDays(next, 1), '00:00') })
    )
      .filter((x) => x.staffId === staffId && x.status !== 'cancelada')
      .sort((x, y) => x.startsAt.localeCompare(y.startsAt))
    expect(day2).toHaveLength(8)
    for (let i = 1; i < day2.length; i++)
      expect(Date.parse(day2[i]!.startsAt)).toBeGreaterThanOrEqual(Date.parse(day2[i - 1]!.endsAt))
    console.info(`Rechazos por la restricción de exclusión (carrera real): ${raced}`)
  })

  it('el reintento con el mismo identificador no duplica la cita', async () => {
    const req = input({ startsAt: clinicInstant(day, '15:30'), requestId: randomUUID() })
    const [first, second] = await Promise.all([a.agenda.schedule(req), b.agenda.schedule(req)])
    expect(first).toBe(second)
  })

  it('una versión desactualizada se rechaza como conflicto', async () => {
    const id = await a.agenda.schedule(input({ startsAt: clinicInstant(day, '16:15') }))
    const appt = (await a.agenda.appointment(id))!
    const v2 = await a.agenda.setStatus(id, appt.version, 'confirmada', null)
    expect(v2).toBeGreaterThan(appt.version)
    expect(await kindOf(b.agenda.setStatus(id, appt.version, 'cancelada', 'Prueba'))).toBe('conflict')
    expect(await kindOf(b.agenda.setStatus(id, v2, 'cancelada', null))).toBe('invalid')
    await b.agenda.setStatus(id, v2, 'cancelada', 'Paciente avisó (ficticio)')
    // Cancelada libera el horario.
    await a.agenda.schedule(input({ startsAt: clinicInstant(day, '16:15'), patientId: patientIds[1]! }))
    const events = await a.agenda.events(id)
    expect(events.map((e) => e.event)).toEqual(expect.arrayContaining(['creada', 'confirmada', 'cancelada']))
  })
})

describe('agenda: reglas de disponibilidad', () => {
  it('fuera de jornada pide confirmación y se registra como sobreturno', async () => {
    const req = input({ startsAt: clinicInstant(day, '07:00'), patientId: patientIds[1]! })
    expect(await kindOf(a.agenda.schedule(req))).toBe('needs_confirmation')
    const id = await a.agenda.schedule({ ...req, force: true, requestId: randomUUID() })
    expect((await a.agenda.appointment(id))?.outsideSchedule).toBe(true)
  })

  it('una ausencia bloquea la reserva', async () => {
    const off = await a.agenda.saveTimeOff(null, {
      staffId,
      startsAt: clinicInstant(day, '10:30'),
      endsAt: clinicInstant(day, '11:30'),
      kind: 'permiso',
      notes: null,
    })
    expect(await kindOf(a.agenda.schedule(input({ startsAt: clinicInstant(day, '10:45'), force: true })))).toBe(
      'invalid',
    )
    await a.agenda.removeTimeOff(off)
  })

  it('reprogramar respeta el solapamiento y vuelve a «programada»', async () => {
    const id = await a.agenda.schedule(input({ startsAt: clinicInstant(day, '08:00'), durationMinutes: 30 }))
    const appt = (await a.agenda.appointment(id))!
    const busy = clinicInstant(day, '09:00') // ocupado por la prueba de concurrencia
    expect(
      await kindOf(
        a.agenda.reschedule(id, appt.version, {
          startsAt: busy,
          staffId,
          branchId,
          durationMinutes: 30,
          reason: null,
          force: false,
        }),
      ),
    ).not.toBe('ok')
    await a.agenda.reschedule(id, appt.version, {
      startsAt: clinicInstant(day, '11:30'),
      staffId,
      branchId,
      durationMinutes: 30,
      reason: 'Prueba',
      force: false,
    })
    const moved = (await a.agenda.appointment(id))!
    expect(moved.status).toBe('programada')
    expect(Date.parse(moved.startsAt)).toBe(Date.parse(clinicInstant(day, '11:30')))
  })

  it('genera recordatorios internos según la configuración', async () => {
    const reminders = await a.agenda.reminders({
      from: clinicInstant(addDays(day, -2), '00:00'),
      to: clinicInstant(addDays(day, 1), '00:00'),
    })
    expect(reminders.length).toBeGreaterThan(0)
    expect(reminders.every((r) => r.appointment.staffId === staffId)).toBe(true)
  })
})

describe('agenda: seguridad', () => {
  it('las citas y su historial solo se escriben mediante las funciones de la agenda', async () => {
    const client = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    await client.auth.signInWithPassword(admin)
    const insert = await client.from('appointments').insert({
      patient_id: patientIds[0],
      service_id: serviceId,
      staff_id: staffId,
      branch_id: branchId,
      starts_at: clinicInstant(day, '16:45'),
      ends_at: clinicInstant(day, '17:00'),
    })
    expect(insert.error).not.toBeNull()
    const ev = (await client.from('appointment_events').select('id').limit(1)).data?.[0]
    expect(ev).toBeDefined()
    const upd = await client.from('appointment_events').update({ reason: 'alterado' }).eq('id', ev!.id).select()
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true)
    const del = await client.from('appointment_events').delete().eq('id', ev!.id).select()
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true)
    await client.auth.signOut()
  })

  it('sin sesión o sin autorización no se leen pacientes ni citas', async () => {
    const anon = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    for (const table of [
      'patients',
      'appointments',
      'appointment_events',
      'staff_schedules',
      'appointment_reminders',
    ]) {
      const { data } = await anon.from(table).select('id').limit(1)
      expect(data ?? [], table).toEqual([])
    }
    const outsiderCreds = { email: 'sinacceso-agenda@local.podolife.test', password: password() }
    await request(resolveTarget('local'), '/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ ...outsiderCreds, email_confirm: true }),
    })
    const outsider = createSupabaseGateway(config)
    await outsider.auth.signIn(outsiderCreds.email, outsiderCreds.password)
    expect(await outsider.patients.list()).toEqual([])
    expect(await kindOf(outsider.agenda.schedule(input({ startsAt: clinicInstant(day, '16:45') })))).not.toBe('ok')
    expect(await kindOf(outsider.patients.save(null, patient(9)))).not.toBe('ok')
    await outsider.auth.signOut()
  })
})

describe('recuperación de contraseña y sesiones', () => {
  it('el enlace de recuperación permite definir una nueva contraseña', async () => {
    const target = resolveTarget('local')
    const link = await request<{ hashed_token?: string; properties?: { hashed_token?: string } }>(
      target,
      '/auth/v1/admin/generate_link',
      { method: 'POST', body: JSON.stringify({ type: 'recovery', email: admin.email }) },
    )
    const tokenHash = link.hashed_token ?? link.properties?.hashed_token
    expect(tokenHash).toBeTruthy()
    const device = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    const verified = await device.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash! })
    expect(verified.error).toBeNull()
    const nueva = password()
    const updated = await device.auth.updateUser({ password: nueva })
    expect(updated.error).toBeNull()
    // El enlace es de un solo uso.
    const reused = await device.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash! })
    expect(reused.error).not.toBeNull()
    admin.password = nueva
    const fresh = createSupabaseGateway(config)
    await fresh.auth.signIn(admin.email, nueva)
    expect(await fresh.auth.isAdmin()).toBe(true)
    await fresh.auth.signOut()
  })

  it('«cerrar sesión en otros dispositivos» revoca las demás sesiones y conserva la actual', async () => {
    const keep = createSupabaseGateway(config)
    const other = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
    await keep.auth.signIn(admin.email, admin.password)
    const signed = await other.auth.signInWithPassword({ email: admin.email, password: admin.password })
    expect(signed.error).toBeNull()
    await keep.auth.signOutOthers()
    const refreshed = await other.auth.refreshSession()
    expect(refreshed.error).not.toBeNull()
    expect(await keep.auth.isAdmin()).toBe(true)
    await keep.auth.signOut()
  })
})
