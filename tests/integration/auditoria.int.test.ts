/**
 * Regresiones de la auditoría técnica del PR #3 contra la pila LOCAL de Supabase.
 * Cada bloque corresponde a un hallazgo. Datos ficticios; no toca los catálogos cargados.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toAppError } from '@/data/errors'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicInstant, weekdayOfKey } from '@/lib/clinic-time'
import { addDays, clinicDateKey } from '@/lib/format'
import type { PatientInput, ReminderSettings, ScheduleAppointmentInput } from '@/types/domain'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'
import { request, resolveTarget } from '../../scripts/supabase/target.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const SECRET = process.env.SUPABASE_SECRET_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !SECRET) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const admin = { email: 'auditoria@local.podolife.test', password: `Prueba-${randomBytes(8).toString('hex')}1` }
const config = { url: URL_LOCAL, publishableKey: PUBLISHABLE }
const H = 3_600_000

let a: DataGateway
let b: DataGateway
let db: SupabaseClient // cliente autenticado del administrador (lecturas directas)
let service: SupabaseClient // clave secreta local: solo para simular el paso del tiempo
let branchId: string
let staffId: string
let serviceId: string
let patientId: string
let patient2: string
let originalSettings: ReminderSettings

const patient = (n: number): PatientInput => ({
  fullName: `Paciente Auditoría ${n}`,
  phone: `8877000${n}`,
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
  patientId,
  serviceId,
  staffId,
  branchId,
  startsAt: inHours(72),
  durationMinutes: 30,
  channel: 'telefono',
  notes: null,
  force: true,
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

/**
 * Instante futuro a `hours` horas enteras del próximo mediodía de la clínica: siempre a la hora en
 * punto, de modo que una cita de 30–45 min nunca cruza la medianoche (independiente de la hora de
 * ejecución) y siempre empieza más tarde que `hours` horas desde ahora.
 */
const ANCHOR = (() => {
  const today = clinicDateKey()
  const noon = Date.parse(clinicInstant(today, '12:00'))
  return noon > Date.now() ? noon : Date.parse(clinicInstant(addDays(today, 1), '12:00'))
})()
const inHours = (hours: number) => new Date(ANCHOR + hours * H).toISOString()

async function remindersOf(appointmentId: string) {
  const { data, error } = await db
    .from('appointment_reminders')
    .select('offset_minutes, for_starts_at, status')
    .eq('appointment_id', appointmentId)
  if (error) throw error
  return (data ?? [])
    .map((r) => `${r.offset_minutes}:${r.status}:${new Date(r.for_starts_at as string).toISOString()}`)
    .sort()
}

beforeAll(async () => {
  await ensureAdmin('local', admin)
  a = createSupabaseGateway(config)
  b = createSupabaseGateway(config)
  await a.auth.signIn(admin.email, admin.password)
  await b.auth.signIn(admin.email, admin.password)
  db = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
  await db.auth.signInWithPassword(admin)
  service = createClient(URL_LOCAL, SECRET, { auth: { persistSession: false, autoRefreshToken: false } })

  const branches = await a.branches.list()
  branchId =
    branches.find((x) => x.isActive)?.id ??
    (await a.branches.create({ code: 'AUD', name: 'Sucursal Auditoría', address: null, phone: null, isActive: true }))
      .id
  staffId = await a.catalog.saveStaff(null, {
    fullName: 'Técnico Auditoría',
    roleTitle: 'Podólogo',
    isTechnician: true,
    isActive: true,
  })
  serviceId = await a.catalog.saveService(null, { name: 'Servicio Auditoría', durationMinutes: 30, isActive: true })
  await a.catalog.setServiceStaff(serviceId, [staffId])
  patientId = await a.patients.save(null, patient(1))
  patient2 = await a.patients.save(null, patient(2))
  originalSettings = await a.agenda.reminderSettings()
  await a.agenda.updateReminderSettings({ ...originalSettings, enabled: true, offsetsMinutes: [1440, 120] })
})

afterAll(async () => {
  if (originalSettings) await a?.agenda.updateReminderSettings(originalSettings).catch(() => undefined)
  await db?.auth.signOut().catch(() => undefined)
  await a?.auth.signOut().catch(() => undefined)
  await b?.auth.signOut().catch(() => undefined)
})

describe('hallazgo 7: idempotencia de schedule_appointment', () => {
  it('10 rondas de 4 solicitudes simultáneas con el mismo identificador: una sola cita por ronda', async () => {
    for (let round = 0; round < 10; round++) {
      const req = input({ startsAt: inHours(200 + round), requestId: randomUUID() })
      const ids = await Promise.all([a, b, a, b].map((g) => g.agenda.schedule(req)))
      expect(new Set(ids).size, `ronda ${round}`).toBe(1)
      const { count } = await db
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('client_request_id', req.requestId)
      expect(count).toBe(1)
    }
  })

  it('mismo identificador con datos distintos se rechaza, también en carrera', async () => {
    const req = input({ startsAt: inHours(230), requestId: randomUUID() })
    const results = await Promise.all([
      kindOf(a.agenda.schedule(req)),
      kindOf(b.agenda.schedule({ ...req, patientId: patient2 })),
      kindOf(a.agenda.schedule({ ...req, startsAt: inHours(231) })),
      kindOf(b.agenda.schedule({ ...req, durationMinutes: 45 })),
    ])
    expect(results.filter((r) => r === 'ok')).toHaveLength(1)
    expect(results.filter((r) => r !== 'ok').every((r) => r === 'invalid')).toBe(true)
    // El reintento idéntico devuelve la cita que quedó registrada.
    const winner = results.indexOf('ok')
    const variants = [
      req,
      { ...req, patientId: patient2 },
      { ...req, startsAt: inHours(231) },
      { ...req, durationMinutes: 45 },
    ]
    const id = await a.agenda.schedule(variants[winner]!)
    expect(id).toMatch(/[0-9a-f-]{36}/)
  })

  it('reauditoría: canal, notas, sobreturno y duración null/explícita forman parte de la huella, en carrera', async () => {
    // Duración null = la del servicio (30 min); la variante explícita de 30 min es otra solicitud.
    const req = input({
      startsAt: inHours(234),
      durationMinutes: null,
      channel: 'whatsapp',
      notes: 'Nota auditoría',
      force: true,
      requestId: randomUUID(),
    })
    const variants: ScheduleAppointmentInput[] = [
      req,
      { ...req, durationMinutes: 30 },
      { ...req, channel: 'telefono' },
      { ...req, notes: 'Otra nota' },
      { ...req, notes: null },
      { ...req, force: false },
    ]
    const results = await Promise.all(variants.map((v, i) => kindOf((i % 2 ? b : a).agenda.schedule(v))))
    expect(
      results.filter((r) => r === 'ok'),
      results.join(','),
    ).toHaveLength(1)
    expect(
      results.filter((r) => r !== 'ok').every((r) => r === 'invalid'),
      results.join(','),
    ).toBe(true)
    const winner = variants[results.indexOf('ok')]!
    const id = await a.agenda.schedule(winner)
    const { count } = await db
      .from('appointments')
      .select('id', { count: 'exact', head: true })
      .eq('client_request_id', req.requestId)
    expect(count).toBe(1)
    // Cada variante distinta de la ganadora se sigue rechazando de forma secuencial.
    for (const v of variants.filter((x) => x !== winner)) {
      expect(await kindOf(b.agenda.schedule(v))).toBe('invalid')
    }
    // Reprogramada la cita, la misma solicitud (contenido idéntico, notas normalizadas) devuelve el mismo id.
    const current = await a.agenda.appointment(id)
    await a.agenda.reschedule(id, current.version, {
      startsAt: inHours(236),
      staffId,
      branchId,
      durationMinutes: 45,
      reason: null,
      force: true,
    })
    expect(await b.agenda.schedule(winner)).toBe(id)
    if (winner.notes) expect(await a.agenda.schedule({ ...winner, notes: `  ${winner.notes}  ` })).toBe(id)
    // Tras reprogramar, una variante distinta sigue rechazándose (no se compara con la cita actual).
    expect(
      await kindOf(
        a.agenda.schedule({ ...winner, channel: winner.channel === 'telefono' ? 'presencial' : 'telefono' }),
      ),
    ).toBe('invalid')
  })

  it('la exclusión por solapamiento no se confunde con el reintento', async () => {
    const at = inHours(240)
    const first = input({ startsAt: at })
    await a.agenda.schedule(first)
    const original = await a.agenda.schedule(first)
    // Otro identificador en el mismo horario: rechazo real (validación previa o exclusión), nunca la cita anterior.
    expect(['conflict', 'invalid']).toContain(
      await kindOf(b.agenda.schedule(input({ startsAt: at, patientId: patient2 }))),
    )
    // Carrera: el reintento del original y una solicitud nueva solapada llegan a la vez.
    const later = inHours(241)
    const retry = input({ startsAt: later })
    const [r1, r2, r3] = await Promise.all([
      a.agenda.schedule(retry).then(
        (x) => x,
        (e: unknown) => toAppError(e).kind,
      ),
      b.agenda.schedule(retry).then(
        (x) => x,
        (e: unknown) => toAppError(e).kind,
      ),
      kindOf(a.agenda.schedule(input({ startsAt: later, patientId: patient2 }))),
    ])
    expect(original).toMatch(/[0-9a-f-]{36}/)
    // Si el original ganó, ambos reintentos devuelven su id; si ganó la otra, ambos se rechazan.
    if (r3 === 'ok') expect([r1, r2].every((x) => x === 'conflict' || x === 'invalid')).toBe(true)
    else expect(r1 === r2 && String(r1).length === 36).toBe(true)
  })
})

describe('concurrencia de la agenda: solicitudes solapadas del mismo técnico', () => {
  // Regresión: dos altas (o reprogramaciones) simultáneas y solapadas del mismo técnico podían
  // bloquearse mutuamente al comprobar la restricción de exclusión; PostgreSQL abortaba una con
  // 40P01 (deadlock detected) tras esperar deadlock_timeout, y el usuario veía «error inesperado».
  // Se usan clientes independientes que llaman a las RPC sin la capa de sesión de la aplicación,
  // como dos dispositivos distintos: así las solicitudes llegan de verdad al mismo tiempo. Se compara
  // el código SQL real (no el tipo traducido), porque el cliente también traduce 40P01 a conflicto.
  const devices: SupabaseClient[] = []
  /** 'ok' o el código SQLSTATE devuelto por el servidor. */
  const outcome = async (c: SupabaseClient, fn: string, args: Record<string, unknown>) => {
    const { error } = await c.rpc(fn, args)
    return error ? String(error.code) : 'ok'
  }
  /** Respuestas de «horario ocupado»: exclusión (23P01) o comprobación previa (P0001). */
  const busy = (code: string) => code === '23P01' || code === 'P0001'
  const scheduleArgs = (startsAt: string, patient: string) => ({
    p_patient_id: patient,
    p_service_id: serviceId,
    p_staff_id: staffId,
    p_branch_id: branchId,
    p_starts_at: startsAt,
    p_duration_minutes: 30,
    p_channel: 'telefono',
    p_notes: null,
    p_force: true,
    p_request_id: randomUUID(),
  })
  const tally = (outcomes: string[]) =>
    JSON.stringify(outcomes.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}))
  const oneWinner = (o: string) => {
    const r = o.split(',')
    return r.filter((x) => x === 'ok').length === 1 && r.filter((x) => x !== 'ok').every(busy)
  }

  beforeAll(async () => {
    for (let i = 0; i < 3; i++) {
      const c = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
      const { error } = await c.auth.signInWithPassword(admin)
      if (error) throw error
      devices.push(c)
    }
  })
  afterAll(async () => {
    await Promise.all(devices.map((c) => c.auth.signOut().catch(() => undefined)))
  })

  it('150 rondas de 2 altas simultáneas y solapadas: una cita y la otra recibe «horario ocupado»', async () => {
    // Sin la serialización por técnico, entre 3 % y 8 % de las rondas terminaba en 40P01.
    const outcomes: string[] = []
    for (let round = 0; round < 150; round++) {
      const at = inHours(600 + round)
      const results = await Promise.all([
        outcome(devices[0]!, 'schedule_appointment', scheduleArgs(at, patientId)),
        outcome(devices[1]!, 'schedule_appointment', scheduleArgs(at, patient2)),
      ])
      outcomes.push([...results].sort().join(','))
    }
    expect(outcomes.every(oneWinner), tally(outcomes)).toBe(true)
    const { count } = await db
      .from('appointments')
      .select('id', { count: 'exact', head: true })
      .eq('staff_id', staffId)
      .gte('starts_at', inHours(600))
      .lt('starts_at', inHours(750))
    expect(count).toBe(150)
  })

  it('60 rondas de 3 reprogramaciones simultáneas al mismo horario: solo una se aplica', async () => {
    const outcomes: string[] = []
    for (let round = 0; round < 60; round++) {
      const base = 800 + round * 4
      const ids: string[] = []
      for (let i = 0; i < 3; i++) {
        const { data, error } = await devices[0]!.rpc(
          'schedule_appointment',
          scheduleArgs(inHours(base + i), i % 2 ? patient2 : patientId),
        )
        if (error) throw error
        ids.push(data as string)
      }
      const target = inHours(base + 3)
      const results = await Promise.all(
        ids.map((id, i) =>
          outcome(devices[i]!, 'reschedule_appointment', {
            p_id: id,
            p_expected_version: 1,
            p_starts_at: target,
            p_staff_id: staffId,
            p_branch_id: branchId,
            p_duration_minutes: 30,
            p_reason: 'Prueba de concurrencia',
            p_force: true,
          }),
        ),
      )
      outcomes.push([...results].sort().join(','))
      const { count } = await db
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('staff_id', staffId)
        .eq('starts_at', target)
      expect(count, `ronda ${round}`).toBe(1)
    }
    expect(outcomes.every(oneWinner), tally(outcomes)).toBe(true)
  })
})

describe('hallazgo 1: recordatorios', () => {
  it('confirmar después del vencimiento no anula el pendiente', async () => {
    const id = await a.agenda.schedule(input({ startsAt: inHours(30) }))
    // Simula que pasó la hora de envío del recordatorio de 24 h sin atenderlo.
    const moved = await service
      .from('appointment_reminders')
      .update({ due_at: new Date(Date.now() - 60_000).toISOString() })
      .eq('appointment_id', id)
      .eq('offset_minutes', 1440)
      .select('id')
    expect(moved.error).toBeNull()
    expect(moved.data).toHaveLength(1)
    const before = await remindersOf(id)
    const appt = (await a.agenda.appointment(id))!
    await a.agenda.setStatus(id, appt.version, 'confirmada', null)
    expect(await remindersOf(id)).toEqual(before)
    expect(before.every((r) => r.includes(':pendiente:'))).toBe(true)
  })

  it('confirmar después de marcarlo enviado no lo vuelve pendiente ni lo duplica', async () => {
    const id = await a.agenda.schedule(input({ startsAt: inHours(50) }))
    const { data } = await db
      .from('appointment_reminders')
      .select('id')
      .eq('appointment_id', id)
      .eq('offset_minutes', 1440)
      .single()
    await a.agenda.setReminderStatus(data!.id as string, 'enviado', 'whatsapp')
    const appt = (await a.agenda.appointment(id))!
    await a.agenda.setStatus(id, appt.version, 'confirmada', null)
    const after = await remindersOf(id)
    expect(after).toHaveLength(2)
    expect(after.filter((r) => r.startsWith('1440:enviado'))).toHaveLength(1)
    expect(after.filter((r) => r.startsWith('120:pendiente'))).toHaveLength(1)
  })

  it('reprogramar anula los de la hora anterior, crea los nuevos y conserva el historial', async () => {
    const start = inHours(60)
    const id = await a.agenda.schedule(input({ startsAt: start }))
    const { data } = await db
      .from('appointment_reminders')
      .select('id')
      .eq('appointment_id', id)
      .eq('offset_minutes', 1440)
      .single()
    await a.agenda.setReminderStatus(data!.id as string, 'enviado', 'llamada')
    const appt = (await a.agenda.appointment(id))!
    const next = inHours(80)
    await a.agenda.reschedule(id, appt.version, {
      startsAt: next,
      staffId,
      branchId,
      durationMinutes: 30,
      reason: 'Prueba ficticia',
      force: true,
    })
    const iso = (s: string) => new Date(s).toISOString()
    expect(await remindersOf(id)).toEqual(
      [
        `120:anulado:${iso(start)}`,
        `120:pendiente:${iso(next)}`,
        `1440:enviado:${iso(start)}`,
        `1440:pendiente:${iso(next)}`,
      ].sort(),
    )
  })

  it('cancelar anula los pendientes', async () => {
    const id = await a.agenda.schedule(input({ startsAt: inHours(90) }))
    const appt = (await a.agenda.appointment(id))!
    await a.agenda.setStatus(id, appt.version, 'cancelada', 'Prueba ficticia')
    expect((await remindersOf(id)).every((r) => r.includes(':anulado:'))).toBe(true)
  })

  it('desactivar los recordatorios los anula de forma visible; reactivarlos los restituye sin duplicar', async () => {
    const id = await a.agenda.schedule(input({ startsAt: inHours(100) }))
    expect(await remindersOf(id)).toHaveLength(2)
    const current = await a.agenda.reminderSettings()
    await a.agenda.updateReminderSettings({ ...current, enabled: false })
    expect((await remindersOf(id)).every((r) => r.includes(':anulado:'))).toBe(true)
    // Una cita nueva sin recordatorios activos no genera ninguno.
    const quiet = await a.agenda.schedule(input({ startsAt: inHours(110) }))
    expect(await remindersOf(quiet)).toEqual([])
    await a.agenda.updateReminderSettings({ ...current, enabled: true })
    const back = await remindersOf(id)
    expect(back).toHaveLength(2)
    expect(back.every((r) => r.includes(':pendiente:'))).toBe(true)
    expect(await remindersOf(quiet)).toHaveLength(2)
  })
})

describe('hallazgo 4: comisiones por vigencia', () => {
  const rule = (over: Record<string, unknown> = {}) => ({
    name: 'Regla Auditoría',
    appliesTo: 'servicio' as const,
    rate: 0.1,
    serviceId,
    staffId: null as string | null,
    validFrom: addDays(clinicDateKey(), 1),
    validTo: null as string | null,
    notes: null,
    isActive: true,
    ...over,
  })
  const rulesOf = async () =>
    (await a.catalog.commissionRules())
      .filter((r) => r.serviceId === serviceId && r.name.startsWith('Regla Auditoría'))
      .sort((x, y) => x.validFrom.localeCompare(y.validFrom))

  it('dos altas simultáneas del mismo alcance: solo una queda activa', async () => {
    const results = await Promise.all([
      kindOf(a.catalog.saveCommissionRule(null, rule())),
      kindOf(b.catalog.saveCommissionRule(null, rule({ rate: 0.11 }))),
    ])
    expect(results.filter((r) => r === 'ok')).toHaveLength(1)
    expect(results.find((r) => r !== 'ok')).toBe('conflict')
    expect((await rulesOf()).filter((r) => r.isActive)).toHaveLength(1)
  })

  it('vigencia intercalada entre la vigente y una futura no queda abierta', async () => {
    const [base] = await rulesOf()
    const today = clinicDateKey()
    const future = await a.catalog.newCommissionVersion(base!.id, addDays(today, 30), 0.15, null)
    const middle = await a.catalog.newCommissionVersion(base!.id, addDays(today, 10), 0.12, null)
    const byId = new Map((await rulesOf()).map((r) => [r.id, r]))
    expect(byId.get(base!.id)?.validTo).toBe(addDays(today, 9))
    expect(byId.get(middle)).toMatchObject({ validFrom: addDays(today, 10), validTo: addDays(today, 29) })
    expect(byId.get(future)).toMatchObject({ validFrom: addDays(today, 30), validTo: null })
    // La regla efectiva para cada fecha es única.
    for (const [offset, rate] of [
      [5, base!.rate],
      [15, '0.12'],
      [45, '0.15'],
    ] as const) {
      const { data, error } = await db.rpc('effective_commission_rule', {
        p_applies_to: 'servicio',
        p_staff_id: staffId,
        p_service_id: serviceId,
        p_item_id: null,
        p_on: addDays(today, offset),
      })
      expect(error).toBeNull()
      expect(Number((data as { rate: string }).rate)).toBe(Number(rate))
    }
  })

  it('una regla individual tiene precedencia; una inactiva no compite', async () => {
    const day = addDays(clinicDateKey(), 50)
    await a.catalog.saveCommissionRule(
      null,
      rule({ name: 'Regla Auditoría inactiva', validFrom: day, isActive: false }),
    )
    await a.catalog.saveCommissionRule(
      null,
      rule({ name: 'Regla Auditoría individual', staffId, rate: 0.2, validFrom: day }),
    )
    const effective = async (staff: string | null) =>
      (
        await db.rpc('effective_commission_rule', {
          p_applies_to: 'servicio',
          p_staff_id: staff,
          p_service_id: serviceId,
          p_item_id: null,
          p_on: day,
        })
      ).data as { rate: string; staff_id: string | null }
    expect(await effective(staffId)).toMatchObject({ staff_id: staffId })
    expect(Number((await effective(staffId)).rate)).toBe(0.2)
    expect(Number((await effective(null)).rate)).toBe(0.15)
    // Activar la inactiva crearía dos generales en la misma fecha: se rechaza.
    const inactive = (await rulesOf()).find((r) => r.name === 'Regla Auditoría inactiva')!
    expect(
      await kindOf(
        a.catalog.saveCommissionRule(inactive.id, { ...inactive, rate: Number(inactive.rate), isActive: true }),
      ),
    ).toBe('conflict')
  })
})

describe('reauditoría: permisos de effective_commission_rule y funciones internas', () => {
  const args = (on: string) => ({
    p_applies_to: 'servicio',
    p_staff_id: staffId,
    p_service_id: serviceId,
    p_item_id: null,
    p_on: on,
  })
  const day = () => addDays(clinicDateKey(), 15)
  let outsider: SupabaseClient
  let anon: SupabaseClient

  beforeAll(async () => {
    const creds = {
      email: `sinacceso-auditoria-${randomBytes(3).toString('hex')}@local.podolife.test`,
      password: `Prueba-${randomBytes(8).toString('hex')}1`,
    }
    await request(resolveTarget('local'), '/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ ...creds, email_confirm: true }),
    })
    outsider = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
    const signed = await outsider.auth.signInWithPassword(creds)
    expect(signed.error).toBeNull()
    anon = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
  })
  afterAll(async () => {
    await outsider?.auth.signOut().catch(() => undefined)
  })

  it('administrador: obtiene la regla vigente', async () => {
    const { data, error } = await db.rpc('effective_commission_rule', args(day()))
    expect(error).toBeNull()
    expect(Number((data as { rate: string }).rate)).toBe(0.12)
  })

  it('usuario autenticado ajeno: la RLS no le devuelve ninguna regla', async () => {
    const { data, error } = await outsider.rpc('effective_commission_rule', args(day()))
    expect(error).toBeNull()
    const row = data as { id?: string | null } | null
    expect(row?.id ?? null).toBeNull()
    expect((await outsider.from('commission_rules').select('id')).data ?? []).toEqual([])
  })

  it('anónimo: sin permiso de ejecución', async () => {
    const { data, error } = await anon.rpc('effective_commission_rule', args(day()))
    expect(error?.code).toBe('42501')
    expect(data).toBeNull()
  })

  it('service_role: obtiene la regla (procesos automatizados del servidor)', async () => {
    const { data, error } = await service.rpc('effective_commission_rule', args(day()))
    expect(error).toBeNull()
    expect(Number((data as { rate: string }).rate)).toBe(0.12)
  })

  it('funciones internas: no las ejecuta anon, ni un usuario ajeno, ni el administrador por API', async () => {
    const calls: [string, Record<string, unknown>][] = [
      ['_appointment_for_request', { p_request_id: randomUUID(), p_fingerprint: {} }],
      [
        '_appointment_request_fingerprint',
        {
          p_patient_id: patientId,
          p_service_id: serviceId,
          p_staff_id: staffId,
          p_branch_id: branchId,
          p_starts_at: inHours(300),
          p_duration_minutes: null,
          p_channel: 'telefono',
          p_notes: null,
          p_force: false,
        },
      ],
      ['_ensure_appointment_reminders', { p_appointment_id: randomUUID() }],
      ['_lock_appointment', { p_id: randomUUID(), p_expected_version: 1 }],
      ['_commission_scope', { p_applies_to: 'servicio', p_staff_id: null, p_service_id: serviceId, p_item_id: null }],
    ]
    for (const [fn, params] of calls) {
      for (const [who, client] of [
        ['anon', anon],
        ['ajeno', outsider],
        ['admin', db],
      ] as const) {
        const { error } = await client.rpc(fn, params)
        // 42501: permiso denegado (no «función inexistente», que haría la prueba vacía).
        expect(error?.code, `${who} → ${fn}: ${error?.message}`).toBe('42501')
      }
    }
  })

  it('funciones expuestas: anon no puede ejecutarlas', async () => {
    const { error } = await anon.rpc('schedule_appointment', {
      p_patient_id: patientId,
      p_service_id: serviceId,
      p_staff_id: staffId,
      p_branch_id: branchId,
      p_starts_at: inHours(300),
      p_duration_minutes: 30,
      p_channel: 'telefono',
      p_notes: null,
      p_force: true,
      p_request_id: randomUUID(),
    })
    expect(error?.code).toBe('42501')
    const version = await anon.rpc('new_commission_rule_version', {
      p_id: randomUUID(),
      p_valid_from: day(),
      p_rate: 0.1,
      p_notes: null,
    })
    expect(version.error?.code).toBe('42501')
  })
})

describe('hallazgo 3: cita que termina a medianoche', () => {
  it('dentro de una jornada hasta el fin del día no se marca fuera de horario', async () => {
    let day = addDays(clinicDateKey(), 20)
    while (weekdayOfKey(day) !== 7) day = addDays(day, 1)
    await a.agenda.saveSchedule(null, {
      staffId,
      branchId,
      weekday: 7,
      startTime: '18:00',
      endTime: '23:59:59',
      breakStart: null,
      breakEnd: null,
    })
    const issues = await a.agenda.check({
      staffId,
      branchId,
      serviceId,
      patientId,
      startsAt: clinicInstant(day, '23:30'),
      endsAt: clinicInstant(addDays(day, 1), '00:00'),
    })
    expect(issues.map((i) => i.code)).toEqual([])
  })
})

describe('hallazgo 5: guardado transaccional de catálogos', () => {
  const sku = `AUD-${randomBytes(3).toString('hex').toUpperCase()}`
  const supply = {
    name: 'Insumo Auditoría',
    sku,
    kind: 'suministro' as const,
    unitCode: 'unidad',
    minStock: null,
    isActive: true,
  }

  it('un fallo intermedio (precio inválido) no deja el artículo creado', async () => {
    const draftId = randomUUID()
    // Un suministro no admite precio de venta: el disparador falla después de insertar el artículo.
    expect(await kindOf(a.catalog.saveItem(null, supply, { draftId, price: { amount: 10 } }))).not.toBe('ok')
    const { data } = await db.from('items').select('id').eq('id', draftId)
    expect(data).toEqual([])
    // Precio negativo: mismo resultado.
    const product = { ...supply, kind: 'producto' as const }
    expect(await kindOf(a.catalog.saveItem(null, product, { draftId, price: { amount: -1 } }))).not.toBe('ok')
    expect((await db.from('items').select('id').eq('sku', sku)).data).toEqual([])
  })

  it('reintentar en paralelo con el mismo identificador: todas las respuestas son el mismo id y no duplica', async () => {
    const draftId = randomUUID()
    const product = { ...supply, kind: 'producto' as const }
    const ids = await Promise.all(
      [a, b, a].map((g) =>
        g.catalog
          .saveItem(null, product, { draftId, price: { amount: 12.5 } })
          .catch((e: unknown) => toAppError(e).kind),
      ),
    )
    // Reauditoría: el guardado se serializa por tabla e identificador; todas las respuestas son el mismo id.
    expect(ids).toEqual([draftId, draftId, draftId])
    expect(await a.catalog.saveItem(null, product, { draftId, price: { amount: 12.5 } })).toBe(draftId)
    const { data: rows } = await db.from('items').select('id').eq('sku', sku)
    expect(rows).toHaveLength(1)
    const { data: prices } = await db.from('item_prices').select('sale_price').eq('item_id', draftId)
    expect(prices).toHaveLength(1)
    expect(Number(prices![0]!.sale_price)).toBe(12.5)
  })

  it('servicio con técnicos y precio: atómico; el reemplazo de técnicos es una sola operación', async () => {
    const draftId = randomUUID()
    const svc = { name: 'Servicio Auditoría TX', durationMinutes: 30, isActive: true }
    // Un técnico inexistente hace fallar la relación: no queda servicio ni precio.
    expect(
      await kindOf(a.catalog.saveService(null, svc, { draftId, staffIds: [randomUUID()], price: { amount: 300 } })),
    ).not.toBe('ok')
    expect((await db.from('services').select('id').eq('id', draftId)).data).toEqual([])
    await a.catalog.saveService(null, svc, { draftId, staffIds: [staffId], price: { amount: 300 } })
    await a.catalog.saveService(null, svc, { draftId, staffIds: [staffId], price: { amount: 300 } })
    const { data: links } = await db.from('service_staff').select('staff_id').eq('service_id', draftId)
    expect(links).toEqual([{ staff_id: staffId }])
    await a.catalog.setServiceStaff(draftId, [])
    expect((await db.from('service_staff').select('staff_id').eq('service_id', draftId)).data).toEqual([])
  })

  it('empleado con salario de vigencia pasada: se rechaza todo', async () => {
    const draftId = randomUUID()
    expect(
      await kindOf(
        a.catalog.saveStaff(
          null,
          { fullName: 'Persona Auditoría TX', roleTitle: null, isTechnician: false, isActive: true },
          {
            draftId,
            compensation: { monthlyBaseSalary: 1000, salaryDayDivisor: 30, validFrom: addDays(clinicDateKey(), -5) },
          },
        ),
      ),
    ).not.toBe('ok')
    expect((await db.from('staff_members').select('id').eq('id', draftId)).data).toEqual([])
  })
})

describe('hallazgo 6: paginación sin pérdida de filas', () => {
  const tag = `Sintético ${randomBytes(3).toString('hex')}`
  const N = 1105 // por encima de max_rows = 1000

  beforeAll(async () => {
    // Inserción masiva con la clave secreta LOCAL (datos ficticios).
    const rows = Array.from({ length: N }, (_, i) => ({
      full_name: `${tag} ${String(i).padStart(4, '0')}`,
      whatsapp_consent: i % 2 === 0,
    }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await service.from('patients').insert(rows.slice(i, i + 500))
      expect(error).toBeNull()
    }
  }, 120_000)

  it('la lista completa supera las 1000 filas sin cortes ni repetidos', async () => {
    const all = await a.patients.list()
    const mine = all.filter((p) => p.fullName.startsWith(tag))
    expect(mine).toHaveLength(N)
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length)
    // Con una página reducida el resultado es idéntico (orden estable con desempate por id).
    const small = createSupabaseGateway(config, { pageSize: 97 })
    await small.auth.signIn(admin.email, admin.password)
    expect((await small.patients.list()).map((p) => p.id)).toEqual(all.map((p) => p.id))
    await small.auth.signOut()
  })

  it('búsqueda en el servidor con total exacto y páginas estables', async () => {
    const first = await a.patients.search({ text: tag.toUpperCase(), status: 'todos', offset: 0, limit: 50 })
    expect(first.total).toBe(N)
    expect(first.rows).toHaveLength(50)
    const seen = new Set<string>()
    for (let offset = 0; offset < N; offset += 400) {
      const page = await a.patients.search({ text: tag, status: 'todos', offset, limit: 400 })
      page.rows.forEach((p) => seen.add(p.id))
    }
    expect(seen.size).toBe(N)
    const one = await a.patients.search({ text: `${tag} 1104`, status: 'activos', offset: 0, limit: 10 })
    // «1104» también puede coincidir con el código de otro paciente sintético (búsqueda por código).
    expect(one.total).toBeLessThanOrEqual(2)
    expect(one.rows.map((p) => p.fullName)).toContain(`${tag} 1104`)
    // Los comodines de LIKE escritos por el usuario se buscan literalmente.
    expect((await a.patients.search({ text: '%', status: 'todos', offset: 0, limit: 5 })).total).toBe(0)
    const counts = await a.patients.counts()
    expect(counts.active).toBeGreaterThanOrEqual(N)
    expect(counts.whatsapp).toBeGreaterThanOrEqual(Math.ceil(N / 2))
  })

  it('agenda, historial del paciente y recordatorios se leen completos con páginas pequeñas', async () => {
    const small = createSupabaseGateway(config, { pageSize: 3 })
    await small.auth.signIn(admin.email, admin.password)
    const from = inHours(400)
    const ids: string[] = []
    for (let i = 0; i < 8; i++) ids.push(await a.agenda.schedule(input({ startsAt: inHours(400 + i) })))
    const range = { from, to: inHours(410) }
    const big = await a.agenda.appointments(range)
    const paged = await small.agenda.appointments(range)
    expect(paged.map((x) => x.id)).toEqual(big.map((x) => x.id))
    expect(ids.every((id) => paged.some((x) => x.id === id))).toBe(true)
    const history = await small.patients.appointments(patientId)
    expect(history.map((x) => x.id)).toEqual((await a.patients.appointments(patientId)).map((x) => x.id))
    const rRange = { from: new Date(Date.now() - 24 * H).toISOString(), to: inHours(500) }
    expect((await small.agenda.reminders(rRange)).map((r) => r.id)).toEqual(
      (await a.agenda.reminders(rRange)).map((r) => r.id),
    )
    await small.auth.signOut()
  })
})

// Al final: «otros dispositivos» revoca las sesiones de renovación de este archivo.
describe('hallazgo 2: sesiones independientes', () => {
  it('cerrar sesión en un equipo no revoca la sesión de otro', async () => {
    const pc = createSupabaseGateway(config)
    const tablet = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
    await pc.auth.signIn(admin.email, admin.password)
    expect((await tablet.auth.signInWithPassword(admin)).error).toBeNull()
    await pc.auth.signOut()
    expect(await pc.auth.getSession()).toBeNull()
    // La otra sesión conserva su token de renovación (prueba real de revocación, no solo el JWT vigente).
    const refreshed = await tablet.auth.refreshSession()
    expect(refreshed.error).toBeNull()
    expect((await tablet.rpc('is_admin')).data).toBe(true)
    await tablet.auth.signOut({ scope: 'local' })
  })

  it('sin red, el cierre bloquea igualmente este equipo y no afecta al otro', async () => {
    const pc = createSupabaseGateway(config)
    const other = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
    await pc.auth.signIn(admin.email, admin.password)
    await other.auth.signInWithPassword(admin)
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      const url = String(args[0] instanceof Request ? args[0].url : args[0])
      if (url.includes('/auth/v1/logout')) throw new TypeError('fetch failed')
      return realFetch(...args)
    }) as typeof fetch
    try {
      await pc.auth.signOut()
    } finally {
      globalThis.fetch = realFetch
    }
    expect(await pc.auth.getSession()).toBeNull()
    expect(await kindOf(pc.patients.list())).not.toBe('ok')
    expect((await other.auth.refreshSession()).error).toBeNull()
    await other.auth.signOut({ scope: 'local' })
  })

  it('«otros dispositivos» es la única acción que revoca las demás sesiones', async () => {
    const keep = createSupabaseGateway(config)
    const other = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
    await keep.auth.signIn(admin.email, admin.password)
    await other.auth.signInWithPassword(admin)
    await keep.auth.signOutOthers()
    expect((await other.auth.refreshSession()).error).not.toBeNull()
    expect(await keep.auth.isAdmin()).toBe(true)
    await keep.auth.signOut()
  })
})
