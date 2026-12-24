/**
 * Carga de DEMOSTRACIÓN: actividad ficticia e identificable sobre los productos y servicios que ya
 * existen, usando las mismas operaciones que la aplicación (y por tanto sus mismas reglas).
 *
 * - Todo ocurre en una sucursal propia («Zona DEMO …»): existencias, costos y caja quedan separados.
 * - No cambia ningún registro original: ni precios, ni costos, ni catálogos, ni personal.
 * - Repetirla no duplica nada (identificadores fijos).
 * - Los movimientos confirmados NO se pueden borrar (historial inmutable): «retirar» solo desactiva
 *   los catálogos de demostración.
 */
import { createHash } from 'node:crypto'
import type { DataGateway } from '@/data/gateway'
import { clinicDateKey } from '@/lib/format'

export const DEMO = {
  branch: { code: 'ZDEMO', name: 'Zona DEMO (datos ficticios)' },
  shop: { code: 'ZDEMO-V', name: 'Zona DEMO Vitrina' },
  clinic: { code: 'ZDEMO-C', name: 'Zona DEMO Clínico' },
  staff: 'Zona DEMO Colaboradora (ficticia)',
  supplier: 'Zona DEMO Proveedor (ficticio)',
  patient: 'Zona DEMO Paciente (ficticio)',
  note: 'DEMO: registro ficticio de demostración',
} as const

const MAX_ITEMS = 8

/** Identificador estable por operación: un reintento devuelve el mismo registro. */
export function demoId(key: string): string {
  const h = createHash('sha256').update(`podolife-demo:${key}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

async function originals(g: DataGateway) {
  const items = (await g.catalog.items()).filter((i) => i.isActive)
  const services = (await g.catalog.services()).filter((s) => s.isActive)
  const products = items.filter((i) => i.kind === 'producto').slice(0, MAX_ITEMS)
  const supplies = items.filter((i) => i.kind === 'suministro').slice(0, MAX_ITEMS)
  return { items, services, products, supplies }
}

/** Inventario previo (solo cantidades: los registros del proceso son públicos). */
export async function inventory(g: DataGateway) {
  const o = await originals(g)
  const loaded = (await g.branches.list()).some((b) => b.code === DEMO.branch.code)
  return {
    alreadyPresent: loaded,
    originals: {
      items: o.items.length,
      pricedProducts: o.items.filter((i) => i.kind === 'producto' && i.currentPrice !== null).length,
      services: o.services.length,
      pricedServices: o.services.filter((s) => s.currentPrice !== null).length,
    },
    create: {
      branches: 1,
      warehouses: 2,
      staffWithDemoSalary: 1,
      suppliers: 1,
      patients: 1,
      purchases: Number(o.products.length > 0) + Number(o.supplies.length > 0),
      sales: Number(o.services.length > 0) + Number(o.products.some((p) => p.currentPrice !== null)),
      consumptions: Number(o.supplies.length > 0),
      expenses: 1,
      advances: 1,
      payrollRuns: 1,
      cashSessions: 1,
    },
    modifyOriginals: 0,
  }
}

export async function apply(g: DataGateway) {
  const o = await originals(g)
  if (o.services.length === 0 && o.products.length === 0) throw new Error('No hay catálogo original que usar.')
  const today = clinicDateKey()

  const branchId =
    (await g.branches.list()).find((b) => b.code === DEMO.branch.code)?.id ??
    (await g.branches.create({ ...DEMO.branch, address: null, phone: null, isActive: true })).id
  if ((await g.operations.cashSessions()).some((s) => s.branchId === branchId && s.status === 'cerrada'))
    return { alreadyLoaded: true }

  const warehouse = async (w: { code: string; name: string }, purpose: 'venta' | 'clinico') =>
    (await g.warehouses.list()).find((x) => x.code === w.code)?.id ??
    (await g.warehouses.create({ ...w, branchId, purpose, isActive: true })).id
  const shopId = await warehouse(DEMO.shop, 'venta')
  const clinicId = await warehouse(DEMO.clinic, 'clinico')

  const methods = (await g.paymentMethods.list()).filter((m) => m.isActive)
  const cash = methods.find((m) => m.kind === 'efectivo')
  const transfer = methods.find((m) => m.kind === 'transferencia') ?? cash
  if (!cash || !transfer) throw new Error('Se necesita un medio de pago en efectivo activo.')

  const staffId =
    (await g.catalog.staff()).find((s) => s.fullName === DEMO.staff)?.id ??
    (await g.catalog.saveStaff(
      null,
      { fullName: DEMO.staff, roleTitle: 'DEMO', isTechnician: true, isActive: true },
      { compensation: { monthlyBaseSalary: 9000, salaryDayDivisor: 30, validFrom: today } },
    ))
  const supplierId =
    (await g.operations.suppliers()).find((s) => s.name === DEMO.supplier)?.id ??
    (await g.operations.saveSupplier(null, { name: DEMO.supplier, notes: DEMO.note }))
  const patientId =
    (await g.patients.list()).find((p) => p.fullName === DEMO.patient)?.id ??
    (await g.patients.save(null, {
      fullName: DEMO.patient,
      phone: null,
      phoneAlt: null,
      email: null,
      nationalId: null,
      birthDate: null,
      address: null,
      notes: DEMO.note,
      whatsappConsent: false,
      isActive: true,
    }))

  const sessionId =
    (await g.operations.cashSessions()).find((s) => s.branchId === branchId && s.status === 'abierta')?.id ??
    (await g.operations.openCash({ branchId, openingCash: 2000, notes: DEMO.note }))

  // Compras al crédito: existencias y costos ficticios SOLO en los almacenes de demostración.
  const buy = async (key: string, warehouseId: string, items: typeof o.items, quantity: number) =>
    items.length === 0
      ? null
      : g.operations.recordPurchase({
          requestId: demoId(key),
          supplierId,
          warehouseId,
          businessDate: today,
          invoiceRef: 'DEMO',
          notes: DEMO.note,
          lines: items.map((i) => ({
            itemId: i.id,
            quantity,
            unitCost: i.currentPrice ? Math.round(Number(i.currentPrice) * 60) / 100 : 25,
          })),
          payments: [],
        })
  const purchaseId = await buy('compra-vitrina', shopId, o.products, 10)
  await buy('compra-clinico', clinicId, o.supplies, 20)
  if (purchaseId) {
    await g.operations.payPurchase({
      requestId: demoId('abono-compra'),
      purchaseId,
      paymentMethodId: cash.id,
      amount: 100,
      reference: 'DEMO',
    })
  }
  if (o.supplies[0]) {
    await g.commerce.postInventory({
      requestId: demoId('consumo'),
      kind: 'consumo',
      warehouseId: clinicId,
      notes: DEMO.note,
      lines: o.supplies.slice(0, 2).map((s) => ({ itemId: s.id, quantity: 2 })),
    })
  }

  const sell = (key: string, line: Parameters<typeof g.commerce.confirmSale>[0]['lines'][number], methodId: string) =>
    g.commerce.confirmSale({
      requestId: demoId(key),
      branchId,
      warehouseId: shopId,
      patientId,
      appointmentId: null,
      customerName: DEMO.patient,
      notes: DEMO.note,
      discountReason: null,
      lines: [line],
      payments: [{ paymentMethodId: methodId, amount: line.unitPrice * line.quantity, reference: 'DEMO' }],
    })
  const service = o.services.find((s) => s.currentPrice !== null) ?? o.services[0]
  if (service) {
    await sell(
      'venta-servicio',
      {
        kind: 'servicio',
        serviceId: service.id,
        staffId,
        quantity: 1,
        // Sin tarifa confirmada se usa un monto ficticio solo en esta venta; el catálogo no cambia.
        unitPrice: Number(service.currentPrice ?? 500),
        discount: 0,
      },
      cash.id,
    )
  }
  const product = o.products.find((p) => p.currentPrice !== null)
  if (product) {
    await sell(
      'venta-producto',
      {
        kind: 'producto',
        itemId: product.id,
        staffId,
        quantity: 1,
        unitPrice: Number(product.currentPrice),
        discount: 0,
      },
      transfer.id,
    )
  }

  await g.operations.recordExpense({
    requestId: demoId('gasto'),
    branchId,
    businessDate: today,
    category: 'DEMO',
    description: DEMO.note,
    amount: 150,
    paymentMethodId: cash.id,
    reference: 'DEMO',
  })
  await g.operations.recordAdvance({
    requestId: demoId('adelanto'),
    staffId,
    branchId,
    amount: 200,
    paymentMethodId: cash.id,
    reference: 'DEMO',
    notes: DEMO.note,
  })

  let run = (await g.operations.payrollRuns()).find((r) => r.lines.some((l) => l.staffId === staffId))
  if (!run) {
    await g.operations.saveAttendance({ staffId, date: today, status: 'trabajado', note: DEMO.note })
    await g.operations.approvePayroll({
      requestId: demoId('planilla'),
      periodStart: today,
      periodEnd: today,
      frequency: 'personalizado',
      notes: DEMO.note,
      lines: [{ staffId, days: 1, bonus: 50, bonusNote: 'Bono DEMO', advanceDeduction: 200 }],
    })
    run = (await g.operations.payrollRuns()).find((r) => r.lines.some((l) => l.staffId === staffId))
  }
  await g.operations.payPayroll({
    requestId: demoId('pago-planilla'),
    lineId: run!.lines.find((l) => l.staffId === staffId)!.id,
    branchId,
    paymentMethodId: cash.id,
    amount: 100,
    reference: 'DEMO',
  })

  const expected = Number((await g.operations.cashSummary(sessionId)).expectedCash)
  await g.operations.submitCashCount({ requestId: demoId('arqueo'), sessionId, countedCash: expected })
  await g.operations.closeCash({ sessionId, notes: DEMO.note })
  return { alreadyLoaded: false }
}

/** Desactiva los catálogos de demostración. No borra ni anula movimientos. */
export async function retire(g: DataGateway) {
  let deactivated = 0
  for (const w of await g.warehouses.list()) {
    if (w.code !== DEMO.shop.code && w.code !== DEMO.clinic.code) continue
    await g.warehouses.update(w.id, { ...w, isActive: false })
    deactivated++
  }
  for (const b of await g.branches.list()) {
    if (b.code !== DEMO.branch.code) continue
    await g.branches.update(b.id, { ...b, isActive: false })
    deactivated++
  }
  for (const s of await g.catalog.staff()) {
    if (s.fullName !== DEMO.staff) continue
    await g.catalog.saveStaff(s.id, {
      fullName: s.fullName,
      roleTitle: s.roleTitle,
      isTechnician: s.isTechnician,
      isActive: false,
    })
    deactivated++
  }
  for (const s of await g.operations.suppliers()) {
    if (s.name !== DEMO.supplier) continue
    await g.operations.saveSupplier(s.id, { name: s.name, notes: s.notes, isActive: false })
    deactivated++
  }
  return { deactivated }
}
