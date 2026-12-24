/** La carga de existencias de prueba, contra la pila LOCAL: exacta, repetible y reversible. */
import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { apply, centralWarehouse, manifest, preview, PRUEBA, undo } from '../../scripts/existencias-prueba/carga.ts'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const account = { email: 'existencias@local.podolife.test', password: `Prueba-${randomBytes(8).toString('hex')}1` }
const tag = randomBytes(3).toString('hex')
let g: DataGateway
let itemA = ''
let itemB = ''

beforeAll(async () => {
  await ensureAdmin('local', account)
  g = createSupabaseGateway({ url: URL_LOCAL, publishableKey: PUBLISHABLE })
  await g.auth.signIn(account.email, account.password)
  // La pila local la comparten otras pruebas: se deja un único almacén de uso general activo.
  if (!(await g.warehouses.list()).some((w) => w.isActive && w.purpose === 'general')) {
    const branch =
      (await g.branches.list()).find((b) => b.isActive)?.id ??
      (
        await g.branches.create({
          code: `EP-${tag}`.toUpperCase(),
          name: 'Sede prueba',
          address: null,
          phone: null,
          isActive: true,
        })
      ).id
    await g.warehouses.create({
      code: `EP-${tag}`.toUpperCase(),
      name: 'Central prueba',
      branchId: branch,
      purpose: 'general',
      isActive: true,
    })
  }
  const general = (await g.warehouses.list()).filter((w) => w.isActive && w.purpose === 'general')
  for (const extra of general.slice(1)) await g.warehouses.update(extra.id, { ...extra, isActive: false })
  const unitCode = (await g.catalog.units())[0]!.code
  const item = (name: string, kind: 'producto' | 'suministro') =>
    g.catalog.saveItem(null, { name: `${name} ${tag}`, sku: null, kind, unitCode, minStock: null, isActive: true })
  itemA = await item('Producto sin conteo', 'producto')
  itemB = await item('Insumo sin conteo', 'suministro')
}, 60_000)

const stockOf = async (itemId: string) => {
  const warehouse = await centralWarehouse(g)
  return (await g.commerce.stock({ warehouseId: warehouse.id })).find((s) => s.itemId === itemId)
}

describe('existencias de prueba', () => {
  it('carga solo lo que no tiene conteo, sin costos, y no se duplica', async () => {
    const catalog = await g.catalog.items()
    const before = await preview(g)
    expect(before.products + before.supplies).toBeGreaterThanOrEqual(2)

    const first = await apply(g)
    expect(first.loaded).toBe(before.products + before.supplies - first.skippedByLot)
    expect((await apply(g)).loaded).toBe(0)
    expect(await g.catalog.items()).toEqual(catalog)

    const rows = await manifest(g)
    expect(rows).toHaveLength(first.total)
    for (const id of [itemA, itemB]) {
      const row = rows.find((r) => r.itemId === id)!
      expect(row.quantity).toBeGreaterThanOrEqual(1)
      expect(row.quantity).toBeLessThanOrEqual(10)
      const stock = (await stockOf(id))!
      expect(Number(stock.quantity)).toBe(row.quantity)
      expect(stock.avgUnitCost).toBeNull()
    }
  }, 120_000)

  it('retira lo cargado y no toca un artículo que ya tuvo otro movimiento', async () => {
    const warehouse = await centralWarehouse(g)
    await g.commerce.postInventory({
      requestId: crypto.randomUUID(),
      kind: 'entrada',
      warehouseId: warehouse.id,
      reference: 'Ingreso posterior',
      lines: [{ itemId: itemB, quantity: 3 }],
    })
    const loadedB = (await manifest(g)).find((r) => r.itemId === itemB)!.quantity

    const result = await undo(g)
    expect(result.itemIdsToCount).toContain(itemB)
    expect(Number((await stockOf(itemA))!.quantity)).toBe(0)
    expect(Number((await stockOf(itemB))!.quantity)).toBe(loadedB + 3)
    expect((await undo(g)).removed).toBe(0)
    const movements = await g.commerce.movements({ from: '2000-01-01', to: '2100-01-01', itemId: itemA })
    expect(movements.map((m) => m.reference).sort()).toEqual([PRUEBA.load, PRUEBA.undo])
  }, 120_000)
})
