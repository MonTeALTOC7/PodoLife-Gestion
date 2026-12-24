/**
 * Integración de la fase 3 con la pila LOCAL de Supabase: ventas e inventario entre dispositivos
 * concurrentes. Cubre existencia nunca negativa, idempotencia ante doble clic, reversión completa
 * ante fallos, transferencias atómicas, anulación con contramovimientos, cambio de precio y permisos.
 * Autosuficiente: crea sus propios catálogos de prueba (datos ficticios) sin tocar los existentes.
 */
import { createClient } from '@supabase/supabase-js'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toAppError } from '@/data/errors'
import type { DataGateway } from '@/data/gateway'
import { createSupabaseGateway } from '@/data/supabase-gateway'
import { clinicDateKey } from '@/lib/format'
import type { SaleInput } from '@/types/domain'
import { ensureAdmin } from '../../scripts/supabase/admin.ts'
import { request, resolveTarget } from '../../scripts/supabase/target.ts'

const URL_LOCAL = process.env.SUPABASE_URL ?? ''
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY ?? ''
const host = URL_LOCAL ? new URL(URL_LOCAL).hostname : ''
if (!['127.0.0.1', 'localhost'].includes(host) || !PUBLISHABLE || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Ejecute con supabase/tests/run-integration.sh (solo pila local).')
}

const password = () => `Prueba-${randomBytes(8).toString('hex')}1`
const admin = { email: 'ventas@local.podolife.test', password: password() }
const config = { url: URL_LOCAL, publishableKey: PUBLISHABLE }
const today = clinicDateKey()
const tag = randomBytes(3).toString('hex').toUpperCase()

let a: DataGateway // caja 1
let b: DataGateway // caja 2 (misma cuenta, otra sesión)
let branchId: string
let saleWh: string
let generalWh: string
let staffId: string
let serviceId: string
let itemId: string
let cashId: string
let cardId: string
let catalogBefore: { items: number; services: number; staff: number }

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p
    return 'ok'
  } catch (error) {
    return toAppError(error).kind
  }
}

const productSale = (qty: number, over: Partial<SaleInput> = {}): SaleInput => ({
  requestId: randomUUID(),
  branchId,
  warehouseId: saleWh,
  patientId: null,
  appointmentId: null,
  customerName: 'Cliente integración',
  notes: null,
  discountReason: null,
  lines: [{ kind: 'producto', itemId, staffId: null, quantity: qty, unitPrice: 200, discount: 0 }],
  payments: [{ paymentMethodId: cashId, amount: 200 * qty }],
  ...over,
})

const stockOf = async (warehouseId: string) =>
  Number((await a.commerce.stock()).find((r) => r.itemId === itemId && r.warehouseId === warehouseId)?.quantity ?? 0)

beforeAll(async () => {
  await ensureAdmin('local', admin)
  a = createSupabaseGateway(config)
  b = createSupabaseGateway(config)
  await a.auth.signIn(admin.email, admin.password)
  await b.auth.signIn(admin.email, admin.password)
  catalogBefore = {
    items: (await a.catalog.items()).length,
    services: (await a.catalog.services()).length,
    staff: (await a.catalog.staff()).length,
  }

  const branches = await a.branches.list()
  branchId =
    branches.find((x) => x.isActive)?.id ??
    (await a.branches.create({ code: 'INT', name: 'Sucursal Integración', address: null, phone: null, isActive: true }))
      .id
  saleWh = (
    await a.warehouses.create({
      branchId,
      code: `INT-V-${tag}`,
      name: `Vitrina ${tag}`,
      purpose: 'venta',
      isActive: true,
    })
  ).id
  generalWh = (
    await a.warehouses.create({
      branchId,
      code: `INT-G-${tag}`,
      name: `Bodega ${tag}`,
      purpose: 'general',
      isActive: true,
    })
  ).id
  const methods = await a.paymentMethods.list()
  cashId =
    methods.find((m) => m.isActive && m.kind === 'efectivo')?.id ??
    (
      await a.paymentMethods.create({
        code: `INT-EF-${tag}`,
        name: 'Efectivo integración',
        kind: 'efectivo',
        requiresReference: false,
        sortOrder: 90,
        isActive: true,
      })
    ).id
  cardId = (
    await a.paymentMethods.create({
      code: `INT-TJ-${tag}`,
      name: `Tarjeta ${tag}`,
      kind: 'tarjeta',
      requiresReference: true,
      sortOrder: 91,
      isActive: true,
    })
  ).id
  // Desde la fase 4 el efectivo exige caja abierta en la sucursal.
  if (!(await a.operations.cashSessions()).some((x) => x.branchId === branchId && x.status === 'abierta'))
    await a.operations.openCash({ branchId, openingCash: 0 })
  staffId = await a.catalog.saveStaff(null, {
    fullName: `Técnico Ventas ${tag}`,
    roleTitle: 'Podólogo',
    isTechnician: true,
    isActive: true,
  })
  serviceId = await a.catalog.saveService(null, { name: `Servicio Ventas ${tag}`, durationMinutes: 30, isActive: true })
  await a.catalog.setServiceStaff(serviceId, [staffId])
  await a.catalog.setServicePrice(serviceId, 600)
  const unit = (await a.catalog.units())[0]!
  itemId = await a.catalog.saveItem(null, {
    name: `Crema Integración ${tag}`,
    sku: `INT-${tag}`,
    kind: 'producto',
    unitCode: unit.code,
    minStock: 1,
    isActive: true,
  })
  await a.catalog.setItemPrice(itemId, 200)
  // Existencia inicial por conteo físico: 5 unidades con costo verificable.
  await a.commerce.postInventory({
    requestId: randomUUID(),
    kind: 'apertura',
    warehouseId: saleWh,
    lines: [{ itemId, quantity: 5, unitCost: 100 }],
  })
})

afterAll(async () => {
  await a?.auth.signOut().catch(() => undefined)
  await b?.auth.signOut().catch(() => undefined)
})

describe('ventas concurrentes', () => {
  it('ocho cobros simultáneos sobre 5 unidades: se venden exactamente 5 y la existencia nunca es negativa', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => kindOf((i % 2 ? b : a).commerce.confirmSale(productSale(1)))),
    )
    expect(results.filter((r) => r === 'ok')).toHaveLength(5)
    expect(results.filter((r) => r !== 'ok').every((r) => r === 'conflict')).toBe(true)
    expect(await stockOf(saleWh)).toBe(0)
    const sales = await a.commerce.sales({ from: today, to: today, text: 'Cliente integración', status: 'confirmada' })
    expect(sales).toHaveLength(5)
    // Numeración única y sin saltos aunque hubo rechazos
    const numbers = sales.map((s) => Number(s.number.slice(2))).sort((x, y) => x - y)
    expect(new Set(numbers).size).toBe(5)
    expect(numbers.at(-1)! - numbers[0]!).toBe(4)
  })

  it('doble clic en dos dispositivos con el mismo identificador: una sola venta', async () => {
    await a.commerce.postInventory({
      requestId: randomUUID(),
      kind: 'entrada',
      warehouseId: saleWh,
      lines: [{ itemId, quantity: 4, unitCost: 130 }],
    })
    const input = productSale(1)
    const [x, y, z] = await Promise.all([
      a.commerce.confirmSale(input),
      b.commerce.confirmSale(input),
      a.commerce.confirmSale(input),
    ])
    expect(new Set([x, y, z]).size).toBe(1)
    expect(await stockOf(saleWh)).toBe(3)
    // El mismo identificador con otro contenido se rechaza
    expect(await kindOf(a.commerce.confirmSale({ ...input, customerName: 'Otro' }))).toBe('conflict')
  })

  it('una falla a mitad de la venta revierte todo (venta, pagos, inventario y comisiones)', async () => {
    const before = await a.commerce.sales({ from: today, to: today, status: 'todas' })
    const bad = productSale(10, {
      lines: [
        { kind: 'servicio', serviceId, staffId, quantity: 1, unitPrice: 600, discount: 0 },
        { kind: 'producto', itemId, staffId, quantity: 10, unitPrice: 200, discount: 0 },
      ],
      payments: [{ paymentMethodId: cashId, amount: 2600 }],
    })
    expect(await kindOf(a.commerce.confirmSale(bad))).toBe('conflict')
    expect(await stockOf(saleWh)).toBe(3)
    expect(await a.commerce.sales({ from: today, to: today, status: 'todas' })).toHaveLength(before.length)
  })

  it('pagos combinados y precio congelado ante un cambio de tarifa', async () => {
    const mixed = await a.commerce.confirmSale(
      productSale(1, {
        lines: [
          { kind: 'servicio', serviceId, staffId, quantity: 1, unitPrice: 600, discount: 0 },
          { kind: 'producto', itemId, staffId, quantity: 1, unitPrice: 200, discount: 20 },
        ],
        discountReason: 'Promoción de prueba',
        payments: [
          { paymentMethodId: cashId, amount: 380, tendered: 400 },
          { paymentMethodId: cardId, amount: 400, reference: 'AUT-001' },
        ],
      }),
    )
    const sale = await a.commerce.sale(mixed)
    // PostgREST entrega numeric como número: se compara por valor.
    expect([sale.total, sale.changeTotal, sale.discountTotal].map(Number)).toEqual([780, 20, 20])
    expect(sale.payments.map((p) => Number(p.amount))).toEqual([380, 400])
    // Tarjeta sin referencia: rechazada
    expect(
      await kindOf(a.commerce.confirmSale(productSale(1, { payments: [{ paymentMethodId: cardId, amount: 200 }] }))),
    ).toBe('invalid')

    // Cambia el precio: la venta pasada conserva su precio y un cobro con el precio anterior se rechaza
    await a.catalog.setItemPrice(itemId, 250)
    expect(await kindOf(a.commerce.confirmSale(productSale(1)))).toBe('conflict')
    expect(Number((await a.commerce.sale(mixed)).lines.find((l) => l.kind === 'producto')?.unitPrice)).toBe(200)
    await a.catalog.setItemPrice(itemId, 200)
  })
})

describe('inventario', () => {
  it('transferencia atómica con costo y kárdex consistente', async () => {
    const vitrina = await stockOf(saleWh)
    await a.commerce.postInventory({
      requestId: randomUUID(),
      kind: 'transferencia',
      warehouseId: saleWh,
      targetWarehouseId: generalWh,
      lines: [{ itemId, quantity: 2 }],
    })
    expect(await stockOf(saleWh)).toBe(vitrina - 2)
    expect(await stockOf(generalWh)).toBe(2)
    // Transferir más de lo disponible no deja cambios parciales
    expect(
      await kindOf(
        a.commerce.postInventory({
          requestId: randomUUID(),
          kind: 'transferencia',
          warehouseId: generalWh,
          targetWarehouseId: saleWh,
          lines: [{ itemId, quantity: 3 }],
        }),
      ),
    ).toBe('conflict')
    expect(await stockOf(generalWh)).toBe(2)
    const kardex = await a.commerce.kardex({ itemId, from: today, to: today })
    expect(Number(kardex.closing)).toBe((await stockOf(saleWh)) + (await stockOf(generalWh)))
    expect(Number(kardex.entries) - Number(kardex.exits)).toBe(Number(kardex.closing) - Number(kardex.opening))
  })

  it('las salidas exigen motivo y el ajuste por conteo registra solo la diferencia', async () => {
    expect(
      await kindOf(
        a.commerce.postInventory({
          requestId: randomUUID(),
          kind: 'merma',
          subtype: 'danado',
          warehouseId: generalWh,
          lines: [{ itemId, quantity: 1 }],
        }),
      ),
    ).toBe('invalid')
    await a.commerce.postInventory({
      requestId: randomUUID(),
      kind: 'ajuste',
      subtype: 'conteo',
      reason: 'Conteo físico de prueba',
      warehouseId: generalWh,
      lines: [{ itemId, counted: 1 }],
    })
    expect(await stockOf(generalWh)).toBe(1)
  })
})

describe('anulación', () => {
  it('anular dos veces a la vez no duplica la reversión; repone existencias y comisiones netas en cero', async () => {
    await a.commerce.postInventory({
      requestId: randomUUID(),
      kind: 'entrada',
      warehouseId: saleWh,
      lines: [{ itemId, quantity: 2, unitCost: 110 }],
    })
    const stock = await stockOf(saleWh)
    const id = await a.commerce.confirmSale(
      productSale(1, {
        lines: [
          { kind: 'servicio', serviceId, staffId, quantity: 1, unitPrice: 600, discount: 0 },
          { kind: 'producto', itemId, staffId, quantity: 1, unitPrice: 200, discount: 0 },
        ],
        payments: [{ paymentMethodId: cashId, amount: 800 }],
      }),
    )
    expect(await stockOf(saleWh)).toBe(stock - 1)
    await Promise.all([
      a.commerce.voidSale(id, 'Anulación de prueba A'),
      b.commerce.voidSale(id, 'Anulación de prueba B'),
    ])
    expect((await a.commerce.sale(id)).status).toBe('anulada')
    expect(await stockOf(saleWh)).toBe(stock)
    const entries = (await a.commerce.commissions({ from: today, to: today })).filter((c) => c.saleId === id)
    expect(entries.reduce((sum, c) => sum + Number(c.amount), 0)).toBe(0)
    expect(entries.filter((c) => c.entryType === 'reversa').length).toBe(
      entries.filter((c) => c.entryType === 'devengo').length,
    )
  })

  it('los reportes concilian ventas, pagos y anulaciones', async () => {
    const report = await a.commerce.salesReport({ from: today, to: today, branchId })
    const paid = report.byPayment.reduce((sum, p) => sum + Number(p.amount), 0)
    expect(paid).toBeCloseTo(Number(report.summary.net), 2)
    expect(report.summary.voidedOperations).toBeGreaterThanOrEqual(1)
    const byDay = report.byDay.reduce((sum, d) => sum + Number(d.net), 0)
    expect(byDay).toBeCloseTo(Number(report.summary.net), 2)
  })
})

describe('seguridad y fases anteriores', () => {
  it('sin sesión o sin autorización no se leen ni registran ventas ni inventario', async () => {
    const anon = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    for (const table of [
      'sales',
      'sale_lines',
      'sale_payments',
      'commission_entries',
      'stock_balances',
      'inventory_movements',
    ]) {
      const { data } = await anon.from(table).select('*').limit(1)
      expect(data ?? [], table).toEqual([])
    }
    const outsiderCreds = { email: 'sinacceso-ventas@local.podolife.test', password: password() }
    await request(resolveTarget('local'), '/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ ...outsiderCreds, email_confirm: true }),
    })
    const outsider = createSupabaseGateway(config)
    await outsider.auth.signIn(outsiderCreds.email, outsiderCreds.password)
    // Sin perfil, la consulta de existencias se rechaza de forma explícita (antes devolvía una lista vacía).
    expect(await kindOf(outsider.commerce.stock())).toBe('forbidden')
    expect(await kindOf(outsider.commerce.confirmSale(productSale(1)))).toBe('forbidden')
    expect(
      await kindOf(
        outsider.commerce.postInventory({
          requestId: randomUUID(),
          kind: 'entrada',
          warehouseId: saleWh,
          lines: [{ itemId, quantity: 1 }],
        }),
      ),
    ).toBe('forbidden')
    await outsider.auth.signOut()
  })

  it('el administrador no puede escribir ni borrar ventas o movimientos directamente', async () => {
    const client = createClient(URL_LOCAL, PUBLISHABLE, { auth: { persistSession: false } })
    await client.auth.signInWithPassword(admin)
    const ins = await client.from('sales').insert({ number: 'V-X', branch_id: branchId }).select()
    expect(ins.error).not.toBeNull()
    const { data: mov } = await client.from('inventory_movements').select('id').limit(1)
    expect(mov?.length).toBe(1)
    const del = await client.from('inventory_movements').delete().eq('id', mov![0]!.id).select()
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true)
    await client.auth.signOut()
  })

  it('los catálogos de las fases 1 y 2 se conservan (solo se agregaron los de esta prueba)', async () => {
    expect((await a.catalog.items()).length).toBe(catalogBefore.items + 1)
    expect((await a.catalog.services()).length).toBe(catalogBefore.services + 1)
    expect((await a.catalog.staff()).length).toBe(catalogBefore.staff + 1)
  })
})
