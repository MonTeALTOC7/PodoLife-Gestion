/**
 * Integración real con la pila local de Supabase: autenticación, seguridad por filas, carga inicial
 * idempotente, pendientes de revisión y sincronización en tiempo real.
 * Requiere una base recién reiniciada (supabase/tests/run-integration.sh lo hace).
 */
import { createClient } from '@supabase/supabase-js'
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import type { DataGateway } from '@/data/gateway'
import { clinicDateKey } from '@/lib/format'
import { applyPayload } from '../../scripts/import/cli.ts'
import { fictitiousPayload } from '../../scripts/import/fixture-payload.ts'
import type { ImportPayload } from '../../scripts/import/payload.ts'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'
import { request, resolveTarget } from '../../scripts/supabase/target.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const password = () => `Prueba-${randomBytes(8).toString('hex')}1`
const admin = { email: 'admin@local.podolife.test', password: password() }
const other = { email: 'sinacceso@local.podolife.test', password: password() }

const config = { url: URL_LOCAL, publishableKey: PUBLISHABLE }
let payload: ImportPayload
let gw: DataGateway

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
  const until = Date.now() + timeoutMs
  for (;;) {
    const value = await fn()
    if (value !== undefined) return value
    if (Date.now() > until) throw new Error('Tiempo de espera agotado')
    await new Promise((r) => setTimeout(r, 300))
  }
}

beforeAll(async () => {
  payload = await fictitiousPayload()
  gw = createSupabaseGateway(config)
})

afterAll(async () => {
  await gw?.auth.signOut().catch(() => undefined)
})

describe('acceso', () => {
  it('rechaza el registro público', async () => {
    const anon = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    const { data, error } = await anon.auth.signUp({ email: 'intruso@local.podolife.test', password: password() })
    expect(error).not.toBeNull()
    expect(data.user).toBeNull()
  })

  it('sin sesión no se leen catálogos ni configuración', async () => {
    const anon = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    for (const table of ['items', 'staff_compensation', 'clinic_settings', 'catalog_review_flags', 'app_admins']) {
      const { data, error } = await anon.from(table).select('*').limit(1)
      expect(error?.code, table).toBe('42501')
      expect(data).toBeNull()
    }
    const rpc = await anon.rpc('admin_import_catalog', { payload: {} })
    expect(rpc.error).not.toBeNull()
  })

  it('el alta del administrador es idempotente', async () => {
    const first = await ensureAdmin('local', admin)
    expect(first).toMatchObject({ userCreated: true, adminRegistered: true })
    const second = await ensureAdmin('local', admin)
    expect(second).toMatchObject({ userId: first.userId, userCreated: false, adminRegistered: false })
  })

  it('el administrador ingresa y es reconocido', async () => {
    const user = await gw.auth.signIn(admin.email, admin.password)
    expect(user.email).toBe(admin.email)
    expect(await gw.auth.isAdmin()).toBe(true)
    await expect(gw.ping()).resolves.toBeUndefined()
  })

  it('los procesos privados rechazan la clave publicable y otros proyectos', () => {
    expect(() => resolveTarget('local', { SUPABASE_URL: URL_LOCAL, SUPABASE_SECRET_KEY: PUBLISHABLE })).toThrow(
      /publicable/,
    )
    expect(() =>
      resolveTarget('nube', { SUPABASE_URL: 'https://otro-proyecto.supabase.co', SUPABASE_SECRET_KEY: 'x' }),
    ).toThrow(/no corresponde/)
    expect(() =>
      resolveTarget('local', { SUPABASE_URL: 'https://ahovrulqrbrsrwsflqfs.supabase.co', SUPABASE_SECRET_KEY: 'x' }),
    ).toThrow(/pila local/)
  })
})

describe('carga inicial', () => {
  let firstSummary: Record<string, { inserted: number; updated: number; kept_user_edits: number }>

  it('precarga catálogos sin transacciones', async () => {
    firstSummary = (await applyPayload(payload, 'local', true)) as typeof firstSummary
    const items = await gw.catalog.items()
    expect(items).toHaveLength(21)
    expect(items.filter((i) => i.kind === 'producto')).toHaveLength(8)
    expect(items.filter((i) => i.kind === 'suministro')).toHaveLength(13)
    expect(items.filter((i) => i.currentPrice !== null)).toHaveLength(7)
    expect(items.find((i) => i.sourceKey === 'item:crema-cebo')?.currentPrice).toBeNull()

    const staff = await gw.catalog.staff()
    expect(staff.map((s) => s.fullName).sort()).toEqual(payload.staff_members.map((s) => s.full_name).sort())
    expect(staff.filter((s) => s.hasBaseSalary)).toHaveLength(3)

    const services = await gw.catalog.services()
    expect(services).toHaveLength(4)
    expect(services.every((s) => s.currentPrice === null && s.durationMinutes === null)).toBe(true)

    const rules = await gw.catalog.commissionRules()
    expect(rules.map((r) => [r.sourceKey, r.rate, r.isActive]).sort()).toEqual(
      payload.commission_rules.map((r) => [r.source_key, String(r.rate), r.is_active ?? true]).sort(),
    )
    expect(rules.find((r) => r.sourceKey === 'rule:equipo')?.isActive).toBe(false)

    const flags = await gw.catalog.reviewFlags()
    expect(flags.filter((f) => !f.resolvedAt)).toHaveLength(payload.review_flags.length)

    const runs = await gw.catalog.importRuns()
    expect(runs).toHaveLength(1)

    // Sin operaciones históricas: no existen tablas transaccionales con datos.
    const target = resolveTarget('local')
    for (const table of ['patients', 'appointments', 'sales', 'expenses', 'cash_sessions']) {
      const res = await fetch(`${target.url}/rest/v1/${table}?select=id&limit=1`, { headers: target.headers })
      if (res.status === 404) continue
      expect(await res.json(), table).toEqual([])
    }
  })

  it('las ediciones del administrador resuelven pendientes y sobreviven a la recarga', async () => {
    const items = await gw.catalog.items()
    const sebo = items.find((i) => i.sourceKey === 'item:crema-cebo')!
    const yodo = items.find((i) => i.sourceKey === 'item:yodo')!
    await gw.catalog.setItemPrice(sebo.id, 777)
    await gw.catalog.saveItem(yodo.id, {
      name: 'Yodo (editado)',
      sku: 'QA-YODO',
      kind: 'producto',
      unitCode: yodo.unitCode,
      minStock: 3,
      isActive: true,
    })
    await gw.catalog.setItemPrice(yodo.id, 175)

    const staff = await gw.catalog.staff()
    const diana = staff.find((s) => s.sourceKey === 'staff:diana-ficticia-paz')!
    await gw.catalog.setCompensation(diana.id, { monthlyBaseSalary: 6000, salaryDayDivisor: 30 })
    await gw.catalog.saveStaff(diana.id, {
      fullName: 'Diana (editada)',
      roleTitle: 'Recepción',
      isTechnician: false,
      isActive: true,
    })

    const services = await gw.catalog.services()
    const masajes = services.find((s) => s.sourceKey === 'srv:masajes')!
    await gw.catalog.setServicePrice(masajes.id, 450)

    const open = (await gw.catalog.reviewFlags()).filter((f) => !f.resolvedAt)
    const resolvedKeys = [
      'item:crema-cebo|sale_price',
      'staff:diana-ficticia-paz|monthly_base_salary',
      'srv:masajes|price',
    ]
    for (const key of resolvedKeys) expect(open.map((f) => `${f.entityKey}|${f.field}`)).not.toContain(key)
    expect(open).toHaveLength(payload.review_flags.length - resolvedKeys.length)

    // Recarga idéntica: no duplica ni sobrescribe.
    const second = (await applyPayload(payload, 'local', true)) as typeof firstSummary
    for (const [entity, s] of Object.entries(second)) {
      if (typeof s === 'object' && s && 'inserted' in s) expect(s.inserted, entity).toBe(0)
    }
    expect(second.items!.kept_user_edits).toBeGreaterThanOrEqual(1)
    expect(second.staff_members!.kept_user_edits).toBeGreaterThanOrEqual(1)

    const after = await gw.catalog.items()
    expect(after).toHaveLength(21)
    expect(Number(after.find((i) => i.id === sebo.id)?.currentPrice)).toBe(777)
    const yodoAfter = after.find((i) => i.id === yodo.id)
    expect(yodoAfter?.name).toBe('Yodo (editado)')
    expect(Number(yodoAfter?.currentPrice)).toBe(175)
    expect((await gw.catalog.staff()).find((s) => s.id === diana.id)?.fullName).toBe('Diana (editada)')
    expect(Number((await gw.catalog.compensation(diana.id))?.monthlyBaseSalary)).toBe(6000)
    expect(Number((await gw.catalog.services()).find((s) => s.id === masajes.id)?.currentPrice)).toBe(450)
    const reopened = (await gw.catalog.reviewFlags()).filter((f) => !f.resolvedAt)
    expect(reopened).toHaveLength(open.length)
    expect(await gw.catalog.importRuns()).toHaveLength(2)
    expect(firstSummary.items!.inserted).toBe(21)
  })

  it('«Marcar revisado» confirma sin alterar el valor', async () => {
    const flag = (await gw.catalog.reviewFlags()).find((f) => !f.resolvedAt && f.field === 'is_technician')!
    await gw.catalog.resolveReviewFlag(flag.id, 'confirmado')
    const updated = (await gw.catalog.reviewFlags()).find((f) => f.id === flag.id)!
    expect(updated.resolution).toBe('confirmado')
    expect(updated.resolvedAt).not.toBeNull()
  })

  it('una regla de comisión nueva resuelve el pendiente variable del servicio', async () => {
    const podologia = (await gw.catalog.services()).find((s) => s.sourceKey === 'srv:podologia')!
    await gw.catalog.saveCommissionRule(null, {
      name: 'Comisión podología (definida por el administrador)',
      appliesTo: 'servicio',
      rate: 0.42,
      serviceId: podologia.id,
      validFrom: clinicDateKey(),
      notes: null,
      isActive: true,
    })
    const open = (await gw.catalog.reviewFlags()).filter((f) => !f.resolvedAt)
    expect(open.find((f) => f.entityKey === 'rule:servicio-podologia')).toBeUndefined()
    const rules = await gw.catalog.commissionRules()
    expect(rules.find((r) => r.serviceName === podologia.name)?.rate).toBe('0.42')
  })
})

describe('propuesta de comisión de equipo', () => {
  it('llega inactiva y su pendiente se resuelve al activarla', async () => {
    const team = (await gw.catalog.commissionRules()).find((r) => r.sourceKey === 'rule:equipo')!
    expect(team).toMatchObject({ isActive: false, rate: '0.04' })
    const isOpen = async () =>
      (await gw.catalog.reviewFlags()).some(
        (f) => !f.resolvedAt && f.entityKey === 'rule:equipo' && f.field === 'activation',
      )
    expect(await isOpen()).toBe(true)
    const input = {
      name: team.name,
      appliesTo: team.appliesTo,
      rate: Number(team.rate),
      serviceId: null,
      validFrom: team.validFrom,
      notes: team.notes,
    }
    await gw.catalog.saveCommissionRule(team.id, { ...input, isActive: false })
    expect(await isOpen()).toBe(true)
    await gw.catalog.saveCommissionRule(team.id, { ...input, isActive: true })
    expect(await isOpen()).toBe(false)
    // La recarga no desactiva la regla editada por el administrador.
    await applyPayload(payload, 'local', true)
    expect((await gw.catalog.commissionRules()).find((r) => r.id === team.id)?.isActive).toBe(true)
  })
})

describe('usuario autenticado sin autorización', () => {
  it('no ve datos operativos', async () => {
    const target = resolveTarget('local')
    await request(target, '/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ email: other.email, password: other.password, email_confirm: true }),
    })
    const outsider = createSupabaseGateway(config)
    await outsider.auth.signIn(other.email, other.password)
    expect(await outsider.auth.isAdmin()).toBe(false)
    expect(await outsider.catalog.items()).toEqual([])
    expect(await outsider.catalog.reviewFlags()).toEqual([])
    await expect(outsider.catalog.setItemPrice((await gw.catalog.items())[0]!.id, 1)).rejects.toBeTruthy()
    await outsider.auth.signOut()
  })
})

describe('sincronización en tiempo real', () => {
  it('otro dispositivo recibe el cambio de un catálogo', async () => {
    const device = createSupabaseGateway(config)
    await device.auth.signIn(admin.email, admin.password)
    const seen = new Set<string>()
    const unsubscribe = device.subscribe((table) => seen.add(table))
    try {
      const item = (await gw.catalog.items()).find((i) => i.sourceKey === 'item:talco')!
      let n = 0
      await waitFor(async () => {
        n += 1
        await gw.catalog.saveItem(item.id, {
          name: `Talco (sincronizado ${n})`,
          sku: null,
          kind: 'producto',
          unitCode: item.unitCode,
          minStock: null,
          isActive: true,
        })
        await new Promise((r) => setTimeout(r, 700))
        return seen.has('items') ? true : undefined
      }, 20_000)
      expect(seen.has('items')).toBe(true)
    } finally {
      unsubscribe()
      await device.auth.signOut()
    }
  })
})
