/**
 * Perfiles contra la pila LOCAL de Supabase real: GoTrue (ingreso), PostgREST (consultas directas con
 * el token de cada persona), la función Edge «admin-usuarios» y las políticas de la base. Datos ficticios.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toAppError } from '@/data/errors'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicInstant, weekdayOfKey } from '@/lib/clinic-time'
import { addDays, clinicDateKey } from '@/lib/format'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const password = () => `Prueba-${randomBytes(8).toString('hex')}1`
const tag = randomBytes(3).toString('hex')
const accounts = {
  admin: { email: 'perfiles@local.podolife.test', password: password() },
  recepcion: { email: `recepcion.${tag}@local.podolife.test`, password: password() },
  uno: { email: `tecnica.uno.${tag}@local.podolife.test`, password: password() },
  dos: { email: `tecnico.dos.${tag}@local.podolife.test`, password: password() },
  segunda: { email: `segunda.${tag}@local.podolife.test`, password: password() },
}
type Who = keyof typeof accounts

const app = {} as Record<Who, DataGateway>
/** Cliente sin la aplicación: consultas directas a la API con la sesión de la persona. */
const api = {} as Record<Who, SupabaseClient>
let branchId: string
let serviceId: string
let staffUno: string
let staffDos: string
let patientUno: string
let patientDos: string
let citaUno: string
let citaDos: string
let cashId: string

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p
    return 'ok'
  } catch (error) {
    return toAppError(error).kind
  }
}

async function enter(who: Who) {
  app[who] = createSupabaseGateway({ url: URL_LOCAL, publishableKey: PUBLISHABLE })
  await app[who].auth.signIn(accounts[who].email, accounts[who].password)
  api[who] = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await api[who].auth.signInWithPassword(accounts[who])
  if (error) throw error
}

beforeAll(async () => {
  await ensureAdmin('local', accounts.admin)
  await enter('admin')
  const a = app.admin
  branchId =
    (await a.branches.list()).find((x) => x.isActive)?.id ??
    (await a.branches.create({ code: 'PRF', name: 'Sucursal Perfiles', address: null, phone: null, isActive: true })).id
  const staff = (name: string) =>
    a.catalog.saveStaff(null, {
      fullName: `${name} ${tag}`,
      roleTitle: 'Podología',
      isTechnician: true,
      isActive: true,
    })
  staffUno = await staff('Técnica Uno')
  staffDos = await staff('Técnico Dos')
  serviceId = await a.catalog.saveService(null, {
    name: `Servicio Perfiles ${tag}`,
    durationMinutes: 30,
    isActive: true,
  })
  await a.catalog.setServiceStaff(serviceId, [staffUno, staffDos])
  const patient = (name: string) =>
    a.patients.save(null, {
      fullName: `${name} ${tag}`,
      phone: null,
      phoneAlt: null,
      email: null,
      nationalId: null,
      birthDate: null,
      address: null,
      notes: null,
      whatsappConsent: false,
      isActive: true,
    })
  patientUno = await patient('Paciente de Uno')
  patientDos = await patient('Paciente de Dos')
  let day = addDays(clinicDateKey(), 15)
  while (weekdayOfKey(day) !== 2) day = addDays(day, 1)
  const schedule = (patientId: string, staffId: string, time: string) =>
    a.agenda.schedule({
      patientId,
      serviceId,
      staffId,
      branchId,
      startsAt: clinicInstant(day, time),
      durationMinutes: null,
      channel: 'telefono',
      notes: null,
      force: true,
      requestId: randomUUID(),
    })
  citaUno = await schedule(patientUno, staffUno, '09:00')
  citaDos = await schedule(patientDos, staffDos, '11:00')
}, 60_000)

afterAll(async () => {
  for (const g of Object.values(app)) await g.auth.signOut().catch(() => {})
})

describe('alta de usuarios desde la aplicación', () => {
  it('sin registro público y solo el administrador crea cuentas', async () => {
    const anon = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    const { error } = await anon.auth.signUp({ email: `libre.${tag}@local.podolife.test`, password: password() })
    expect(error).toBeTruthy()
    const call = await anon.functions.invoke('admin-usuarios', {
      body: { action: 'create', ...accounts.segunda, role: 'administrador', displayName: 'Intrusa' },
    })
    expect(call.error).toBeTruthy()

    const create = (who: 'recepcion' | 'uno' | 'dos', role: 'recepcion' | 'tecnico', staffId: string | null) =>
      app.admin.users.create({ ...accounts[who], role, displayName: who, staffId })
    await create('recepcion', 'recepcion', null)
    await create('uno', 'tecnico', staffUno)
    await create('dos', 'tecnico', staffDos)
    await expect(create('dos', 'tecnico', staffDos)).rejects.toMatchObject({ kind: 'duplicate' })
    for (const who of ['recepcion', 'uno', 'dos'] as const) await enter(who)
    expect((await app.uno.auth.access())?.staffId).toBe(staffUno)

    // Ni recepción ni técnico crean usuarios, por la aplicación ni llamando a la función.
    for (const who of ['recepcion', 'uno'] as const) {
      const input = { ...accounts.segunda, role: 'administrador' as const, displayName: 'No' }
      expect(await kindOf(app[who].users.create(input))).toBe('forbidden')
      expect(await kindOf(app[who].users.assign(input))).toBe('forbidden')
      const direct = await api[who].from('app_users').insert({ user_id: randomUUID(), role: 'administrador' })
      expect(direct.error?.code).toBe('42501')
    }
  }, 60_000)
})

describe('técnico: solo su ficha y sus pacientes, también con consultas directas', () => {
  it('lee únicamente lo asignado', async () => {
    const rows = async (table: string, column = 'id') => {
      const { data, error } = await api.uno.from(table).select(column)
      expect(error).toBeNull()
      return (data as unknown as Record<string, string>[]).map((r) => r[column])
    }
    expect(await rows('patients')).toEqual([patientUno])
    expect(await rows('appointments')).toEqual([citaUno])
    expect(await rows('staff_members')).toEqual([staffUno])
    expect(new Set(await rows('appointment_events', 'appointment_id'))).toEqual(new Set([citaUno]))
    for (const table of ['sales', 'sale_payments', 'cash_sessions', 'staff_compensation', 'expenses', 'cash_flows']) {
      const { data, error } = await api.uno.from(table).select('*')
      expect(error ? error.code : data?.length).toSatisfy((v) => v === 0 || v === '42501')
    }
    expect(await kindOf(app.uno.patients.get(patientDos))).toBe('not_found')
    expect((await app.uno.patients.list()).map((p) => p.id)).toEqual([patientUno])
  })

  it('no modifica citas ni pacientes ajenos', async () => {
    const status = await api.uno.rpc('set_appointment_status', {
      p_id: citaDos,
      p_expected_version: null,
      p_status: 'confirmada',
    })
    expect(status.error?.code).toBe('P0002')
    const patch = await api.uno.from('patients').update({ phone: '8888 0000' }).eq('id', patientUno).select('id')
    expect(patch.data ?? []).toHaveLength(0)
    const move = await api.uno.from('appointments').update({ staff_id: staffUno }).eq('id', citaDos)
    expect(move.error?.code).toBe('42501')
  })

  it('las notas quedan en el paciente de la cita, con autor y fecha del servidor', async () => {
    const note = { patient_id: patientUno, kind: 'observacion', body: 'Nota directa por API' }
    const insert = (over: Record<string, unknown>) =>
      api.uno
        .from('patient_visit_notes')
        .insert({ ...note, ...over })
        .select()
        .single()
    expect((await insert({ appointment_id: citaDos })).error?.hint).toBe('cita_de_otro_paciente')
    expect((await insert({ patient_id: patientDos })).error?.code).toBe('42501')
    expect((await insert({ author_id: randomUUID() })).error?.code).toBe('42501')
    expect((await insert({ created_at: '2020-01-01T00:00:00Z' })).error?.code).toBe('42501')
    const ok = await insert({ appointment_id: citaUno })
    expect(ok.error).toBeNull()
    const { data: me } = await api.uno.auth.getUser()
    expect(ok.data).toMatchObject({ author_id: me.user!.id, author_name: 'uno' })
    expect(Math.abs(Date.now() - Date.parse(String(ok.data!.created_at)))).toBeLessThan(120_000)
    // Ni el administrador puede atar una nota a la cita de otro paciente.
    const cross = await api.admin.from('patient_visit_notes').insert({ ...note, appointment_id: citaDos })
    expect(cross.error?.hint).toBe('cita_de_otro_paciente')
    await app.uno.patients.addNote({
      patientId: patientUno,
      appointmentId: citaUno,
      kind: 'seguimiento',
      body: 'Por la app',
    })
    expect(await app.dos.patients.notes(patientUno)).toHaveLength(0)
    expect(await app.admin.patients.notes(patientUno)).toHaveLength(2)
  })
})

describe('recepción y separación entre arqueo y autorización', () => {
  it('recepción no lee finanzas, salarios ni notas clínicas', async () => {
    for (const table of ['staff_compensation', 'expenses', 'purchases', 'payroll_runs', 'patient_visit_notes']) {
      const { data, error } = await api.recepcion.from(table).select('*')
      expect(error).toBeNull()
      expect(data).toHaveLength(0)
    }
    expect((await api.recepcion.rpc('report_sales', { p_from: '2026-01-01', p_to: '2026-12-31' })).error?.code).toBe(
      '42501',
    )
  })

  it('el cierre anterior no cierra, recepción no autoriza y quien contó tampoco si hay otro administrador', async () => {
    const a = app.admin
    for (const s of await a.operations.cashSessions()) {
      if (s.status !== 'abierta' || s.branchId !== branchId) continue
      const expected = Number((await a.operations.cashSummary(s.id)).expectedCash)
      await a.operations.submitCashCount({ requestId: randomUUID(), sessionId: s.id, countedCash: expected })
      await a.operations.closeCash({ sessionId: s.id })
    }
    cashId = await a.operations.openCash({ branchId, openingCash: 500 })
    const old = await api.admin.rpc('close_cash_session', { p_session_id: cashId, p_counted_cash: 500, p_notes: null })
    expect(old.error?.hint).toBe('version_desactualizada')

    const count = (justification: string | null) =>
      a.operations.submitCashCount({ requestId: randomUUID(), sessionId: cashId, countedCash: 450, justification })
    await count(null)
    await count('Faltante sin comprobante de retiro')
    expect(await kindOf(a.operations.closeCash({ sessionId: cashId }))).not.toBe('ok')
    const note = 'Autorización de prueba con un motivo suficientemente detallado'
    expect(await kindOf(app.recepcion.operations.authorizeCashException({ sessionId: cashId, note }))).toBe('forbidden')

    await a.users.create({ ...accounts.segunda, role: 'administrador', displayName: 'Segunda administradora' })
    await enter('segunda')
    await expect(a.operations.authorizeCashException({ sessionId: cashId, note, singleAdmin: true })).rejects.toThrow(
      /hay otra persona que puede autorizar/,
    )
    expect((await app.segunda.operations.cashDetail(cashId)).authorizationMode).toBe('independiente')
    await app.segunda.operations.authorizeCashException({ sessionId: cashId, note })
    const detail = await a.operations.cashDetail(cashId)
    expect(detail).toMatchObject({ closeKind: 'excepcional', selfAuthorized: false })
  }, 60_000)

  it('cobro en efectivo y cierre simultáneos: ningún movimiento queda fuera del arqueo', async () => {
    const a = app.admin
    for (let round = 0; round < 6; round++) {
      const id = await a.operations.openCash({ branchId, openingCash: 100 })
      await a.operations.submitCashCount({ requestId: randomUUID(), sessionId: id, countedCash: 100 })
      const [movement, close] = await Promise.allSettled([
        app.recepcion.operations.cashMovement({
          requestId: randomUUID(),
          sessionId: id,
          kind: 'ingreso',
          amount: 10,
          reason: 'Ingreso simultáneo',
        }),
        a.operations.closeCash({ sessionId: id }),
      ])
      // Exactamente una de las dos gana: o entra el movimiento (y hay que recontar) o se cierra sin él.
      expect([movement.status, close.status].filter((s) => s === 'fulfilled')).toHaveLength(1)
      if (close.status === 'rejected') {
        await a.operations.submitCashCount({ requestId: randomUUID(), sessionId: id, countedCash: 110 })
        await a.operations.closeCash({ sessionId: id })
      }
      const session = (await a.operations.cashSessions()).find((s) => s.id === id)!
      expect(Number(session.difference)).toBe(0)
      expect(Number(session.expectedCash)).toBe(movement.status === 'fulfilled' ? 110 : 100)
    }
  }, 60_000)
})

describe('permisos individuales', () => {
  it('los decide la base con la sesión abierta: conceder, retirar y volver a la plantilla', async () => {
    const id = async () => (await app.admin.users.list()).find((u) => u.email === accounts.recepcion.email)!
    const { userId, permissions: base } = await id()
    const expenses = () => api.recepcion.from('expenses').select('id')
    const service = () =>
      api.recepcion.from('services').update({ duration_minutes: 45 }).eq('id', serviceId).select('id')
    expect((await service()).data).toHaveLength(0)

    // Conceder: rige de inmediato, sin volver a ingresar.
    await app.admin.users.setPermissions(userId, [...base, 'catalog.write', 'finance.read', 'finance.write'])
    expect((await service()).data).toHaveLength(1)
    const access = await app.recepcion.auth.access()
    expect(access).toMatchObject({ role: 'recepcion', customized: true })
    expect(access!.permissions).toContain('finance.write')
    expect(
      await kindOf(
        app.recepcion.operations.saveSupplier(null, {
          name: `Proveedor ${tag}`,
          phone: null,
          taxId: null,
          notes: null,
          isActive: true,
        }),
      ),
    ).toBe('ok')
    expect((await expenses()).error).toBeNull()
    expect((await api.recepcion.from('staff_compensation').select('*')).data).toHaveLength(0)
    expect(await id()).toMatchObject({ customized: true })

    // No se ajusta a sí misma ni escribe las tablas; la función interna no está expuesta.
    expect(await kindOf(app.recepcion.users.setPermissions(userId, [...base, 'payroll.read']))).toBe('forbidden')
    const direct = await api.recepcion
      .from('app_user_permissions')
      .insert({ user_id: userId, permission: 'payroll.read', granted: true })
    expect(direct.error?.code).toBe('42501')
    const internal = await api.recepcion.rpc('_configured_permissions', { p_user_id: userId, p_role: 'administrador' })
    expect(internal.error).toBeTruthy()
    // Ni el administrador concede la administración de usuarios suelta, ni una combinación incompleta.
    await expect(app.admin.users.setPermissions(userId, [...base, 'users.manage'])).rejects.toThrow(
      /depende del perfil/,
    )
    await expect(app.admin.users.setPermissions(userId, [...base, 'finance.write'])).rejects.toThrow(/incompleta/)

    // Volver a la plantilla corta lo concedido en la misma sesión.
    await app.admin.users.setPermissions(userId, null)
    expect((await service()).data).toHaveLength(0)
    expect(await app.recepcion.auth.access()).toMatchObject({ customized: false })
    expect([...(await id()).permissions].sort()).toEqual([...base].sort())
  }, 60_000)
})

describe('desactivación', () => {
  it('corta el acceso de una sesión abierta e impide volver a ingresar', async () => {
    const id = (await app.admin.users.list()).find((u) => u.email === accounts.uno.email)!.userId
    expect(await app.admin.users.setActive(id, false)).toEqual({ loginUpdated: true })
    expect(await app.uno.auth.access()).toBeNull()
    expect((await api.uno.from('patients').select('id')).data).toHaveLength(0)
    const again = createSupabaseGateway({ url: URL_LOCAL, publishableKey: PUBLISHABLE })
    await expect(again.auth.signIn(accounts.uno.email, accounts.uno.password)).rejects.toBeTruthy()
    await app.admin.users.setActive(id, true)
    await again.auth.signIn(accounts.uno.email, accounts.uno.password)
    expect((await again.auth.access())?.role).toBe('tecnico')
  }, 60_000)
})
