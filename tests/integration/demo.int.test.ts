/** La carga de demostración, contra la pila LOCAL: no altera originales y repetirla no duplica. */
import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicDateKey } from '@/lib/format'
import { apply, DEMO, inventory, retire } from '../../scripts/demo/carga.ts'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const account = { email: 'demo@local.podolife.test', password: `Prueba-${randomBytes(8).toString('hex')}1` }
const tag = randomBytes(3).toString('hex')
let g: DataGateway

beforeAll(async () => {
  await ensureAdmin('local', account)
  g = createSupabaseGateway({ url: URL_LOCAL, publishableKey: PUBLISHABLE })
  await g.auth.signIn(account.email, account.password)
  if (!(await g.paymentMethods.list()).some((m) => m.isActive && m.kind === 'efectivo')) {
    await g.paymentMethods.create({
      code: `DM-${tag}`.toUpperCase(),
      name: `Efectivo ${tag}`,
      kind: 'efectivo',
      requiresReference: false,
      sortOrder: 96,
      isActive: true,
    })
  }
  await g.catalog.saveItem(null, {
    name: `Producto original ${tag}`,
    sku: null,
    kind: 'producto',
    unitCode: (await g.catalog.units())[0]!.code,
    minStock: null,
    isActive: true,
  })
  await g.catalog.saveService(null, { name: `Servicio original ${tag}`, durationMinutes: 30, isActive: true })
}, 60_000)

const originals = async () => ({
  items: (await g.catalog.items()).map((i) => ({ ...i })),
  services: await g.catalog.services(),
})

describe('carga de demostración', () => {
  it('crea actividad aparte, sin tocar el catálogo, y es repetible', async () => {
    const before = await originals()
    expect((await inventory(g)).modifyOriginals).toBe(0)
    expect(await apply(g)).toEqual({ alreadyLoaded: false })
    expect(await apply(g)).toEqual({ alreadyLoaded: true })
    expect(await originals()).toEqual(before)

    const today = clinicDateKey()
    const branch = (await g.branches.list()).find((b) => b.code === DEMO.branch.code)!
    const sessions = (await g.operations.cashSessions()).filter((s) => s.branchId === branch.id)
    expect(sessions).toHaveLength(1)
    expect(sessions[0]!.status).toBe('cerrada')
    expect(Number(sessions[0]!.difference)).toBe(0)
    const expenses = await g.operations.expenses({ from: today, to: today })
    expect(expenses.filter((e) => e.branchId === branch.id)).toHaveLength(1)
    const stock = await g.commerce.stock({ branchId: branch.id })
    expect(stock.some((s) => Number(s.quantity) > 0)).toBe(true)

    expect((await retire(g)).deactivated).toBeGreaterThanOrEqual(5)
    expect((await g.branches.list()).find((b) => b.id === branch.id)!.isActive).toBe(false)
  }, 120_000)
})
