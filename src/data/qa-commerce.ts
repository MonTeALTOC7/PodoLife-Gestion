/**
 * Réplica en memoria (modo QA, datos ficticios) de las reglas de inventario y ventas de la fase 3.
 * Sigue las funciones SQL `post_inventory_document`, `confirm_sale`, `void_sale` y los reportes:
 * mismas validaciones, numeración, costo promedio, idempotencia, comisiones y reversiones.
 * La fuente de verdad real es PostgreSQL; esta réplica solo alimenta la demostración y las pruebas
 * de interfaz. No maneja lotes (la interfaz no los expone en esta fase).
 */
import type {
  Appointment,
  Branch,
  CommissionEntryRow,
  CommissionRule,
  CostStatus,
  InventoryDocumentInput,
  InventoryDocumentKind,
  InventorySubtype,
  ItemRow,
  Kardex,
  MovementRow,
  Patient,
  PaymentMethod,
  PayMode,
  RotationRow,
  Sale,
  SaleInput,
  SaleLine,
  SalePayment,
  SalesReport,
  SaleSummary,
  ServiceRow,
  StaffMember,
  StockRow,
  Warehouse,
} from '@/types/domain'
import { clinicParts } from '@/lib/clinic-time'
import { AppError } from './errors'
import type { CommerceGateway } from './gateway'

interface QaBalance {
  warehouseId: string
  itemId: string
  quantity: number
  avgUnitCost: number | null
  costStatus: CostStatus
}

interface QaDocument {
  id: string
  number: string
  kind: InventoryDocumentKind
  subtype: InventorySubtype | null
  branchId: string
  warehouseId: string
  targetWarehouseId: string | null
  reason: string | null
  reference: string | null
  notes: string | null
  saleId: string | null
  requestId: string | null
  fingerprint: string | null
  businessDate: string
  createdAt: string
}

interface QaMovement {
  id: number
  documentId: string
  itemId: string
  warehouseId: string
  quantity: number
  unitCost: number | null
  balanceAfter: number
  businessDate: string
  createdAt: string
}

interface QaSaleLine extends Omit<
  SaleLine,
  'staffName' | 'quantity' | 'catalogPrice' | 'unitPrice' | 'discount' | 'lineTotal'
> {
  quantity: number
  catalogPrice: number | null
  unitPrice: number
  discount: number
  lineTotal: number
  costTotal: number | null
}

export interface QaSale {
  id: string
  number: string
  status: 'confirmada' | 'anulada'
  branchId: string
  warehouseId: string | null
  patientId: string | null
  appointmentId: string | null
  customerName: string | null
  subtotal: number
  discountTotal: number
  total: number
  changeTotal: number
  discountReason: string | null
  notes: string | null
  requestId: string
  fingerprint: string
  businessDate: string
  soldAt: string
  voidedAt: string | null
  voidReason: string | null
  lines: QaSaleLine[]
  payments: {
    lineNo: number
    paymentMethodId: string
    amount: number
    tendered: number | null
    reference: string | null
  }[]
}

export interface QaCommission {
  id: string
  saleId: string
  lineNo: number
  staffId: string
  /** Servicio o producto (planilla: desglose de comisiones). */
  appliesTo?: 'servicio' | 'producto'
  entryType: 'devengo' | 'reversa'
  ruleName: string
  ruleValidFrom: string
  rate: number
  baseAmount: number
  amount: number
  businessDate: string
}

export interface QaCommerceState {
  counters: Record<string, number>
  balances: QaBalance[]
  documents: QaDocument[]
  movements: QaMovement[]
  movementSeq: number
  sales: QaSale[]
  commissions: QaCommission[]
}

const attentionDateOf = (startsAt: string | undefined) => (startsAt ? clinicParts(startsAt).dateKey : null)

export function emptyCommerce(): QaCommerceState {
  return { counters: {}, balances: [], documents: [], movements: [], movementSeq: 0, sales: [], commissions: [] }
}

export interface CommerceHost {
  items: ItemRow[]
  services: ServiceRow[]
  staff: StaffMember[]
  branches: Branch[]
  warehouses: Warehouse[]
  paymentMethods: PaymentMethod[]
  commissionRules: CommissionRule[]
  patients: Patient[]
  appointments: Pick<Appointment, 'id' | 'patientId' | 'status' | 'startsAt'>[]
  itemPrice: (itemId: string) => string | null
  /** Modalidad de pago vigente (réplica de `staff_pay_mode`). */
  payMode?: (staffId: string, on: string) => PayMode | null
  servicePrice: (serviceId: string) => string | null
  commerce: QaCommerceState
  /** Fase 4: el efectivo exige caja abierta en la sucursal. */
  hasOpenCash?: (branchId: string) => boolean
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10_000) / 10_000
const money = (n: number) => n.toFixed(2)
const qty = (n: number) => String(round4(n))
const fail = (message: string): never => {
  throw new AppError('invalid', message)
}
/** Equivale a las reglas con pista de conflicto en PostgreSQL (el estado cambió mientras se preparaba). */
const conflict = (message: string): never => {
  throw new AppError('conflict', message)
}
const insufficient = (name: string, available: number, requested: number): never => {
  throw new AppError(
    'conflict',
    `Existencia insuficiente de «${name}»: disponible ${qty(available)}, solicitado ${qty(requested)}.`,
  )
}

export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export function createQaCommerce(
  host: () => CommerceHost,
  io: {
    guard: () => Promise<void>
    persist: () => void
    today: () => string
    newId: () => string
    /** Guardia de fondos de caja (una anulación devuelve efectivo). */
    guardFunds: <T>(fn: () => T) => T
  },
): CommerceGateway & {
  seed(input: InventoryDocumentInput): void
  /** Para la réplica de las fases 4 y 5 (compras, caja y planilla), dentro de su propia transacción. */
  internals: {
    post(input: InventoryDocumentInput): string
    sales(): QaSale[]
    commissions(): QaCommission[]
    consumption(from: string, to: string): { quantity: number; unitCost: number | null }[]
    stock(): { itemId: string; quantity: number; avgUnitCost: number | null }[]
  }
} {
  const c = () => host().commerce

  /** Réplica de una transacción: si algo falla, el estado comercial vuelve atrás por completo. */
  function tx<T>(fn: () => T): T {
    const h = host()
    const snapshot = structuredClone(h.commerce)
    try {
      const result = fn()
      io.persist()
      return result
    } catch (error) {
      Object.assign(h.commerce, snapshot)
      throw error
    }
  }

  function nextNumber(series: string, prefix: string) {
    const n = (c().counters[series] ?? 0) + 1
    c().counters[series] = n
    return `${prefix}-${String(n).padStart(6, '0')}`
  }

  function balance(warehouseId: string, itemId: string): QaBalance {
    let b = c().balances.find((x) => x.warehouseId === warehouseId && x.itemId === itemId)
    if (!b) {
      b = { warehouseId, itemId, quantity: 0, avgUnitCost: null, costStatus: 'sin_existencia' }
      c().balances.push(b)
    }
    return b
  }

  /** Réplica de `_apply_stock`. */
  function applyStock(doc: QaDocument, itemId: string, warehouseId: string, quantity: number, unitCost: number | null) {
    const item = host().items.find((i) => i.id === itemId)!
    const b = balance(warehouseId, itemId)
    const next = round4(b.quantity + quantity)
    if (next < 0) insufficient(item.name, b.quantity, -quantity)
    let cost: number | null
    if (quantity > 0) {
      cost = unitCost
      if (b.quantity === 0) {
        b.avgUnitCost = unitCost
        b.costStatus = unitCost === null ? 'pendiente' : 'valorado'
      } else if (b.costStatus === 'valorado' && unitCost !== null) {
        b.avgUnitCost = round4((b.quantity * b.avgUnitCost! + quantity * unitCost) / next)
      } else {
        b.avgUnitCost = null
        b.costStatus = 'pendiente'
      }
    } else {
      cost = b.avgUnitCost
      if (next === 0) {
        b.avgUnitCost = null
        b.costStatus = 'sin_existencia'
      }
    }
    b.quantity = next
    c().movements.push({
      id: ++c().movementSeq,
      documentId: doc.id,
      itemId,
      warehouseId,
      quantity,
      unitCost: cost,
      balanceAfter: next,
      businessDate: io.today(),
      createdAt: new Date().toISOString(),
    })
    return cost
  }

  function assertFits(item: ItemRow | undefined, wh: Warehouse, kind: string) {
    if (!item) fail('No se encontró el artículo.')
    if (wh.purpose === 'venta' && item!.kind !== 'producto')
      fail(`El almacén «${wh.name}» es de venta: no admite el suministro clínico «${item!.name}».`)
    if (wh.purpose === 'clinico' && item!.kind !== 'suministro')
      fail(`El almacén «${wh.name}» es clínico: no admite el producto comercial «${item!.name}».`)
    if (kind === 'consumo' && item!.kind !== 'suministro')
      fail(`El consumo en atención es solo para suministros clínicos; «${item!.name}» es un producto comercial.`)
  }

  function newDocument(fields: Partial<QaDocument> & Pick<QaDocument, 'kind' | 'branchId' | 'warehouseId'>) {
    const doc: QaDocument = {
      id: io.newId(),
      number: nextNumber('inventario', 'INV'),
      subtype: null,
      targetWarehouseId: null,
      reason: null,
      reference: null,
      notes: null,
      saleId: null,
      requestId: null,
      fingerprint: null,
      businessDate: io.today(),
      createdAt: new Date().toISOString(),
      ...fields,
    }
    c().documents.push(doc)
    return doc
  }

  function postInventory(input: InventoryDocumentInput): string {
    const fp = stable({ ...input, requestId: undefined })
    const existing = c().documents.find((d) => d.requestId === input.requestId)
    if (existing) {
      if (existing.fingerprint !== fp)
        conflict('El identificador de la solicitud ya se usó para otro documento con datos distintos.')
      return existing.id
    }
    const h = host()
    const wh = h.warehouses.find((w) => w.id === input.warehouseId)
    if (!wh || !wh.isActive) fail('Seleccione un almacén activo.')
    const target = input.kind === 'transferencia' ? h.warehouses.find((w) => w.id === input.targetWarehouseId) : null
    if (input.kind === 'transferencia' && (!target || !target.isActive || target.id === wh!.id))
      fail('Seleccione un almacén de destino activo y distinto del de origen.')
    if (input.kind === 'ajuste' && !['conteo', 'correccion'].includes(input.subtype ?? ''))
      fail('Indique si el ajuste es por conteo físico o corrección.')
    if (input.kind === 'merma' && !['danado', 'vencido', 'perdido'].includes(input.subtype ?? ''))
      fail('Indique si la merma es por producto dañado, vencido o perdido.')
    if (
      ['ajuste', 'merma', 'salida', 'devolucion_proveedor'].includes(input.kind) &&
      (input.reason ?? '').trim().length < 3
    )
      fail('Indique el motivo (mínimo 3 caracteres).')
    if (input.lines.length === 0) fail('Agregue al menos un artículo.')

    const doc = newDocument({
      kind: input.kind,
      subtype: input.kind === 'ajuste' || input.kind === 'merma' ? (input.subtype ?? null) : null,
      branchId: wh!.branchId,
      warehouseId: wh!.id,
      targetWarehouseId: target?.id ?? null,
      reason: input.reason?.trim() || null,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      requestId: input.requestId,
      fingerprint: fp,
    })
    let done = 0
    const seen = new Set<string>()
    const lines = [...input.lines].sort((a, b) => a.itemId.localeCompare(b.itemId))
    for (const line of lines) {
      const item = h.items.find((i) => i.id === line.itemId)
      assertFits(item, wh!, input.kind)
      if (target) assertFits(item, target, input.kind)
      if (!item!.isActive && (input.kind === 'apertura' || input.kind === 'entrada'))
        fail(`El artículo «${item!.name}» está inactivo.`)
      const cost = line.unitCost ?? null
      if (cost !== null && cost < 0) fail('El costo no puede ser negativo.')
      if (input.kind === 'ajuste' && input.subtype === 'conteo') {
        if (line.counted === undefined || line.counted < 0) fail(`Indique la existencia contada de «${item!.name}».`)
        const diff = round4(line.counted! - balance(wh!.id, item!.id).quantity)
        if (diff !== 0) {
          applyStock(doc, item!.id, wh!.id, diff, diff > 0 ? cost : null)
          done++
        }
        continue
      }
      const q = line.quantity ?? 0
      if (!q || (input.kind !== 'ajuste' && q < 0)) fail(`Indique una cantidad válida para «${item!.name}».`)
      if (input.kind === 'apertura') {
        if (seen.has(item!.id) || c().movements.some((m) => m.itemId === item!.id && m.warehouseId === wh!.id))
          fail(`El artículo «${item!.name}» ya tiene movimientos en este almacén: use un ajuste por conteo físico.`)
        seen.add(item!.id)
      }
      if (input.kind === 'apertura' || input.kind === 'entrada' || (input.kind === 'ajuste' && q > 0)) {
        applyStock(doc, item!.id, wh!.id, q, cost)
      } else if (input.kind === 'transferencia') {
        if (cost !== null) fail('La transferencia conserva el costo del origen: no indique costo.')
        const out = applyStock(doc, item!.id, wh!.id, -q, null)
        applyStock(doc, item!.id, target!.id, q, out)
      } else {
        if (cost !== null) fail('Las salidas se valoran al costo promedio: no indique costo.')
        applyStock(doc, item!.id, wh!.id, -Math.abs(q), null)
      }
      done++
    }
    if (done === 0) fail('El conteo coincide con la existencia registrada: no hay diferencias que ajustar.')
    return doc.id
  }

  /** Réplica de `effective_commission_rule`. */
  function effectiveRule(
    appliesTo: string,
    staffId: string,
    serviceId: string | null,
    itemId: string | null,
    on: string,
  ) {
    // Modalidad «fijo»: no devenga comisiones.
    if (host().payMode?.(staffId, on) === 'fijo') return undefined
    return host()
      .commissionRules.filter(
        (r) =>
          r.isActive &&
          r.appliesTo === appliesTo &&
          (r.staffId === null || r.staffId === staffId) &&
          (r.serviceId === null || r.serviceId === serviceId) &&
          ((r.itemId ?? null) === null || r.itemId === itemId) &&
          r.validFrom <= on &&
          (r.validTo === null || on <= r.validTo),
      )
      .sort(
        (a, b) =>
          Number(b.staffId !== null) - Number(a.staffId !== null) ||
          Number(b.serviceId !== null || (b.itemId ?? null) !== null) -
            Number(a.serviceId !== null || (a.itemId ?? null) !== null) ||
          b.validFrom.localeCompare(a.validFrom),
      )[0]
  }

  function confirmSale(input: SaleInput): string {
    const fp = stable({ ...input, requestId: undefined })
    const existing = c().sales.find((s) => s.requestId === input.requestId)
    if (existing) {
      if (existing.fingerprint !== fp)
        conflict('El identificador del cobro ya se usó para otra venta con datos distintos.')
      return existing.id
    }
    const h = host()
    const today = io.today()
    const branch = h.branches.find((b) => b.id === input.branchId)
    if (!branch || !branch.isActive) fail('Seleccione una sucursal activa.')
    if (input.lines.length === 0) fail('Agregue al menos un producto o servicio.')
    const hasProducts = input.lines.some((l) => l.kind === 'producto')
    const wh = hasProducts ? h.warehouses.find((w) => w.id === input.warehouseId) : undefined
    if (hasProducts && (!wh || !wh.isActive || wh.branchId !== branch!.id || wh.purpose === 'clinico'))
      fail('Seleccione un almacén de venta activo de la sucursal.')
    let patientId = input.patientId
    if (input.appointmentId) {
      const appt = h.appointments.find((a) => a.id === input.appointmentId)
      if (!appt) fail('No se encontró la cita.')
      if (appt!.status === 'cancelada' || appt!.status === 'no_asistio')
        fail('La cita está cancelada o el paciente no asistió: no se puede cobrar.')
      if (patientId && patientId !== appt!.patientId) fail('La cita corresponde a otro paciente.')
      patientId = appt!.patientId
      if (c().sales.some((s) => s.appointmentId === appt!.id && s.status === 'confirmada'))
        conflict('La cita ya tiene un cobro confirmado.')
    }

    const sale: QaSale = {
      id: io.newId(),
      number: nextNumber('venta', 'V'),
      status: 'confirmada',
      branchId: branch!.id,
      warehouseId: wh?.id ?? null,
      patientId,
      appointmentId: input.appointmentId,
      customerName: input.customerName?.trim() || null,
      subtotal: 0,
      discountTotal: 0,
      total: 0,
      changeTotal: 0,
      discountReason: input.discountReason?.trim() || null,
      notes: input.notes?.trim() || null,
      requestId: input.requestId,
      fingerprint: fp,
      businessDate: today,
      soldAt: new Date().toISOString(),
      voidedAt: null,
      voidReason: null,
      lines: [],
      payments: [],
    }
    c().sales.push(sale)
    const doc = hasProducts
      ? newDocument({ kind: 'venta', branchId: branch!.id, warehouseId: wh!.id, saleId: sale.id })
      : null

    input.lines.forEach((l, index) => {
      const n = index + 1
      const staff = l.staffId ? h.staff.find((s) => s.id === l.staffId) : undefined
      if (l.staffId && (!staff || !staff.isActive)) fail(`Línea ${n}: el empleado indicado no está activo.`)
      if (!(l.quantity > 0)) fail(`Línea ${n}: la cantidad debe ser mayor que cero.`)
      if (l.discount < 0 || round2(l.discount) !== l.discount) fail(`Línea ${n}: descuento inválido.`)
      let description: string
      let catalog: number | null
      if (l.kind === 'producto') {
        const item = h.items.find((i) => i.id === l.itemId)
        if (!item || !item.isActive) fail(`Línea ${n}: el producto no existe o está inactivo.`)
        if (item!.kind !== 'producto') fail(`«${item!.name}» es un suministro clínico: no se vende.`)
        const price = h.itemPrice(item!.id)
        if (price === null)
          fail(`El producto «${item!.name}» no tiene precio de venta vigente. Regístrelo en Inventario.`)
        catalog = Number(price)
        if (l.unitPrice !== catalog)
          throw new AppError(
            'conflict',
            `El precio de «${item!.name}» cambió a C$ ${money(catalog)}. Actualice el carrito y confirme de nuevo.`,
          )
        description = item!.name
      } else {
        const service = h.services.find((s) => s.id === l.serviceId)
        if (!service || !service.isActive) fail(`Línea ${n}: el servicio no existe o está inactivo.`)
        if (!Number.isInteger(l.quantity)) fail(`Línea ${n}: los servicios se cobran en unidades enteras.`)
        if (!staff || !staff.isTechnician) fail(`Indique el técnico responsable de «${service!.name}».`)
        if (service!.staffIds.length > 0 && !service!.staffIds.includes(staff!.id))
          fail(`${staff!.fullName} no está habilitado para «${service!.name}».`)
        if (!(l.unitPrice >= 0) || round2(l.unitPrice) !== l.unitPrice) fail(`Indique el precio de «${service!.name}».`)
        const price = h.servicePrice(service!.id)
        catalog = price === null ? null : Number(price)
        description = service!.name
      }
      const gross = round2(l.quantity * l.unitPrice)
      if (l.discount > gross) fail(`Línea ${n}: el descuento supera el importe.`)
      const line: QaSaleLine = {
        lineNo: n,
        kind: l.kind,
        itemId: l.kind === 'producto' ? (l.itemId ?? null) : null,
        serviceId: l.kind === 'servicio' ? (l.serviceId ?? null) : null,
        description,
        staffId: staff?.id ?? null,
        quantity: l.quantity,
        catalogPrice: catalog,
        unitPrice: l.unitPrice,
        discount: l.discount,
        lineTotal: round2(gross - l.discount),
        costTotal: null,
      }
      sale.lines.push(line)
      sale.subtotal = round2(sale.subtotal + gross)
      sale.discountTotal = round2(sale.discountTotal + l.discount)
      if (staff) {
        const rule = effectiveRule(l.kind, staff.id, line.serviceId, line.itemId ?? null, today)
        if (rule) {
          c().commissions.push({
            id: io.newId(),
            saleId: sale.id,
            lineNo: n,
            staffId: staff.id,
            appliesTo: l.kind,
            entryType: 'devengo',
            ruleName: rule.name,
            ruleValidFrom: rule.validFrom,
            rate: Number(rule.rate),
            baseAmount: line.lineTotal,
            amount: round2(line.lineTotal * Number(rule.rate)),
            businessDate: today,
          })
        }
      }
    })

    if (doc) {
      const byItem = new Map<string, number>()
      for (const l of sale.lines) if (l.itemId) byItem.set(l.itemId, (byItem.get(l.itemId) ?? 0) + l.quantity)
      for (const [itemId, q] of [...byItem].sort(([a], [b]) => a.localeCompare(b))) {
        const unit = applyStock(doc, itemId, wh!.id, -q, null)
        for (const l of sale.lines.filter((x) => x.itemId === itemId))
          l.costTotal = unit === null ? null : round4(unit * l.quantity)
      }
    }

    sale.total = round2(sale.subtotal - sale.discountTotal)
    if (sale.discountTotal > 0 && (input.discountReason ?? '').trim().length < 3)
      fail('Indique el motivo del descuento autorizado.')
    if (sale.total > 0 && input.payments.length === 0) fail('Registre al menos un pago.')
    let paid = 0
    input.payments.forEach((p, index) => {
      const n = index + 1
      const method = h.paymentMethods.find((m) => m.id === p.paymentMethodId)
      if (!method || !method.isActive) fail(`Pago ${n}: seleccione un medio de pago activo.`)
      if (!(p.amount > 0) || round2(p.amount) !== p.amount) fail(`Pago ${n}: importe inválido.`)
      if (method!.kind === 'efectivo' && h.hasOpenCash && !h.hasOpenCash(sale.branchId))
        fail('La caja está cerrada: ábrala para cobrar en efectivo.')
      const tendered = p.tendered ?? null
      if (tendered !== null && (method!.kind !== 'efectivo' || tendered < p.amount))
        fail(`Pago ${n}: el efectivo recibido solo aplica a efectivo y no puede ser menor que el importe.`)
      if (method!.requiresReference && !(p.reference ?? '').trim())
        fail(`Pago ${n}: «${method!.name}» requiere referencia.`)
      sale.payments.push({
        lineNo: n,
        paymentMethodId: method!.id,
        amount: p.amount,
        tendered,
        reference: p.reference?.trim() || null,
      })
      paid = round2(paid + p.amount)
      sale.changeTotal = round2(sale.changeTotal + (tendered === null ? 0 : tendered - p.amount))
    })
    if (paid !== sale.total) fail(`Los pagos (C$ ${money(paid)}) no coinciden con el total (C$ ${money(sale.total)}).`)
    return sale.id
  }

  function voidSale(id: string, reason: string) {
    const sale = c().sales.find((s) => s.id === id)
    if (!sale) throw new AppError('not_found', 'No se encontró la venta.')
    if (sale.status === 'anulada') return
    if (reason.trim().length < 5) fail('Indique el motivo de la anulación (mínimo 5 caracteres).')
    const h = host()
    const cash = sale.payments.some(
      (p) => h.paymentMethods.find((m) => m.id === p.paymentMethodId)?.kind === 'efectivo',
    )
    if (cash && h.hasOpenCash && !h.hasOpenCash(sale.branchId))
      fail('La caja está cerrada: ábrala para devolver el efectivo.')
    const out = c().documents.find((d) => d.saleId === id && d.kind === 'venta')
    if (out) {
      const doc = newDocument({
        kind: 'anulacion_venta',
        branchId: out.branchId,
        warehouseId: out.warehouseId,
        saleId: id,
        reason: reason.trim(),
      })
      for (const m of c().movements.filter((x) => x.documentId === out.id))
        applyStock(doc, m.itemId, m.warehouseId, -m.quantity, m.unitCost)
    }
    for (const e of c().commissions.filter((x) => x.saleId === id && x.entryType === 'devengo')) {
      c().commissions.push({
        ...e,
        id: io.newId(),
        entryType: 'reversa',
        baseAmount: -e.baseAmount,
        amount: -e.amount,
        businessDate: io.today(),
      })
    }
    Object.assign(sale, { status: 'anulada', voidedAt: new Date().toISOString(), voidReason: reason.trim() })
  }

  const summary = (s: QaSale): SaleSummary => {
    const h = host()
    return {
      id: s.id,
      number: s.number,
      status: s.status,
      branchId: s.branchId,
      branchName: h.branches.find((b) => b.id === s.branchId)?.name ?? '—',
      patientId: s.patientId,
      patientName: h.patients.find((p) => p.id === s.patientId)?.fullName ?? null,
      customerName: s.customerName,
      appointmentId: s.appointmentId,
      total: money(s.total),
      businessDate: s.businessDate,
      soldAt: s.soldAt,
    }
  }

  const docOf = (id: string) => c().documents.find((d) => d.id === id)!
  const saleNumber = (id: string | null) => (id ? (c().sales.find((s) => s.id === id)?.number ?? null) : null)

  return {
    /** Carga de demostración (sin espera de red): misma lógica que un documento real. */
    seed(input) {
      tx(() => postInventory(input))
    },
    internals: {
      post: (input) => postInventory(input),
      sales: () => c().sales,
      commissions: () => c().commissions,
      consumption: (from, to) => {
        const ids = new Set(
          c()
            .documents.filter((d) => d.kind === 'consumo' || d.kind === 'merma')
            .map((d) => d.id),
        )
        return c().movements.filter((m) => ids.has(m.documentId) && m.businessDate >= from && m.businessDate <= to)
      },
      stock: () => c().balances.map((b) => ({ itemId: b.itemId, quantity: b.quantity, avgUnitCost: b.avgUnitCost })),
    },
    async stock(filter = {}) {
      await io.guard()
      const h = host()
      const rows: StockRow[] = []
      const warehouses = h.warehouses.filter(
        (w) =>
          w.isActive &&
          (!filter.branchId || w.branchId === filter.branchId) &&
          (!filter.warehouseId || w.id === filter.warehouseId),
      )
      for (const item of [...h.items].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))) {
        for (const w of warehouses) {
          const fits =
            w.purpose === 'general' ||
            (w.purpose === 'venta' && item.kind === 'producto') ||
            (w.purpose === 'clinico' && item.kind === 'suministro')
          if (!fits) continue
          const b = c().balances.find((x) => x.warehouseId === w.id && x.itemId === item.id)
          if (!item.isActive && !(b && b.quantity > 0)) continue
          rows.push({
            itemId: item.id,
            itemName: item.name,
            sku: item.sku,
            kind: item.kind,
            unitName: item.unitName,
            warehouseId: w.id,
            warehouseName: w.name,
            branchId: w.branchId,
            branchName: h.branches.find((x) => x.id === w.branchId)?.name ?? '—',
            quantity: qty(b?.quantity ?? 0),
            minStock: item.minStock,
            avgUnitCost: b?.avgUnitCost === null || b === undefined ? null : b.avgUnitCost.toFixed(4),
            costStatus: b?.costStatus ?? 'sin_existencia',
            stockValue: b && b.costStatus === 'valorado' ? money(round2(b.quantity * b.avgUnitCost!)) : null,
            salePrice: item.kind === 'producto' ? h.itemPrice(item.id) : null,
            counted: c().movements.some((m) => m.itemId === item.id && m.warehouseId === w.id),
            nearestExpiry: null,
          })
        }
      }
      return rows
    },
    async postInventory(input) {
      await io.guard()
      return tx(() => postInventory(input))
    },
    async movements(query) {
      await io.guard()
      const h = host()
      return c()
        .movements.filter(
          (m) =>
            m.businessDate >= query.from &&
            m.businessDate <= query.to &&
            (!query.warehouseId || m.warehouseId === query.warehouseId) &&
            (!query.itemId || m.itemId === query.itemId),
        )
        .map((m): MovementRow => {
          const d = docOf(m.documentId)
          const item = h.items.find((i) => i.id === m.itemId)!
          return {
            id: m.id,
            businessDate: m.businessDate,
            createdAt: m.createdAt,
            documentNumber: d.number,
            kind: d.kind,
            subtype: d.subtype,
            reason: d.reason,
            reference: d.reference,
            saleNumber: saleNumber(d.saleId),
            itemId: item.id,
            itemName: item.name,
            itemKind: item.kind,
            warehouseId: m.warehouseId,
            warehouseName: h.warehouses.find((w) => w.id === m.warehouseId)?.name ?? '—',
            quantityIn: m.quantity > 0 ? qty(m.quantity) : null,
            quantityOut: m.quantity < 0 ? qty(-m.quantity) : null,
            unitCost: m.unitCost === null ? null : m.unitCost.toFixed(4),
            balanceAfter: qty(m.balanceAfter),
          }
        })
    },
    async kardex(query) {
      await io.guard()
      const h = host()
      const base = c().movements.filter(
        (m) => m.itemId === query.itemId && (!query.warehouseId || m.warehouseId === query.warehouseId),
      )
      const opening = round4(base.filter((m) => m.businessDate < query.from).reduce((a, m) => a + m.quantity, 0))
      let running = opening
      const rows = base
        .filter((m) => m.businessDate >= query.from && m.businessDate <= query.to)
        .map((m) => {
          running = round4(running + m.quantity)
          const d = docOf(m.documentId)
          return {
            id: m.id,
            businessDate: m.businessDate,
            createdAt: m.createdAt,
            documentNumber: d.number,
            kind: d.kind,
            subtype: d.subtype,
            reason: d.reason,
            reference: d.reference,
            saleNumber: saleNumber(d.saleId),
            warehouseName: h.warehouses.find((w) => w.id === m.warehouseId)?.name ?? '—',
            quantity: qty(m.quantity),
            unitCost: m.unitCost === null ? null : m.unitCost.toFixed(4),
            balance: qty(running),
          }
        })
      const entries = rows.reduce((a, r) => a + Math.max(0, Number(r.quantity)), 0)
      const exits = rows.reduce((a, r) => a + Math.max(0, -Number(r.quantity)), 0)
      return {
        opening: qty(opening),
        entries: qty(entries),
        exits: qty(exits),
        closing: qty(running),
        rows,
      } satisfies Kardex
    },
    async confirmSale(input) {
      await io.guard()
      return tx(() => confirmSale(input))
    },
    async voidSale(id, reason) {
      await io.guard()
      tx(() => io.guardFunds(() => voidSale(id, reason)))
    },
    async sales(query) {
      await io.guard()
      const text = query.text?.trim().toLowerCase()
      return c()
        .sales.filter(
          (s) =>
            s.businessDate >= query.from &&
            s.businessDate <= query.to &&
            (!query.patientId || s.patientId === query.patientId) &&
            (!query.status || query.status === 'todas' || s.status === query.status),
        )
        .map(summary)
        .filter(
          (s) => !text || `${s.number} ${s.customerName ?? ''} ${s.patientName ?? ''}`.toLowerCase().includes(text),
        )
        .sort((a, b) => b.soldAt.localeCompare(a.soldAt))
    },
    async appointmentSaleId(appointmentId) {
      await io.guard()
      return c().sales.find((x) => x.appointmentId === appointmentId && x.status === 'confirmada')?.id ?? null
    },
    async sale(id) {
      await io.guard()
      const h = host()
      const s = c().sales.find((x) => x.id === id)
      if (!s) throw new AppError('not_found', 'No se encontró la venta.')
      return {
        ...summary(s),
        warehouseId: s.warehouseId,
        subtotal: money(s.subtotal),
        discountTotal: money(s.discountTotal),
        paidTotal: money(s.total),
        changeTotal: money(s.changeTotal),
        discountReason: s.discountReason,
        notes: s.notes,
        voidedAt: s.voidedAt,
        voidReason: s.voidReason,
        lines: s.lines.map(
          (l): SaleLine => ({
            lineNo: l.lineNo,
            kind: l.kind,
            itemId: l.itemId,
            serviceId: l.serviceId,
            description: l.description,
            staffId: l.staffId,
            staffName: h.staff.find((m) => m.id === l.staffId)?.fullName ?? null,
            quantity: qty(l.quantity),
            catalogPrice: l.catalogPrice === null ? null : money(l.catalogPrice),
            unitPrice: money(l.unitPrice),
            discount: money(l.discount),
            lineTotal: money(l.lineTotal),
          }),
        ),
        payments: s.payments.map((p): SalePayment => {
          const m = h.paymentMethods.find((x) => x.id === p.paymentMethodId)
          return {
            lineNo: p.lineNo,
            paymentMethodId: p.paymentMethodId,
            methodName: m?.name ?? '—',
            methodKind: m?.kind ?? 'otro',
            amount: money(p.amount),
            tendered: p.tendered === null ? null : money(p.tendered),
            reference: p.reference,
          }
        }),
      } satisfies Sale
    },
    async salesReport(query) {
      await io.guard()
      const h = host()
      const all = c().sales.filter(
        (s) =>
          s.businessDate >= query.from &&
          s.businessDate <= query.to &&
          (!query.branchId || s.branchId === query.branchId),
      )
      const ok = all.filter((s) => s.status === 'confirmada')
      const voided = all.filter((s) => s.status === 'anulada')
      const lines = ok.flatMap((s) => s.lines)
      const products = lines.filter((l) => l.kind === 'producto')
      const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0))
      const net = sum(ok.map((s) => s.total))
      const group = <K extends string, T>(xs: T[], key: (x: T) => K) => {
        const m = new Map<K, T[]>()
        for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x])
        return [...m]
      }
      const okIds = new Set(ok.map((s) => s.id))
      return {
        summary: {
          operations: ok.length,
          gross: money(sum(ok.map((s) => s.subtotal))),
          discount: money(sum(ok.map((s) => s.discountTotal))),
          net: money(net),
          averageTicket: money(ok.length ? round2(net / ok.length) : 0),
          productsNet: money(sum(products.map((l) => l.lineTotal))),
          servicesNet: money(sum(lines.filter((l) => l.kind === 'servicio').map((l) => l.lineTotal))),
          productCost: products.every((l) => l.costTotal !== null)
            ? products.length
              ? money(sum(products.map((l) => l.costTotal!)))
              : null
            : null,
          productLinesWithoutCost: products.filter((l) => l.costTotal === null).length,
          voidedOperations: voided.length,
          voidedTotal: money(sum(voided.map((s) => s.total))),
        },
        byDay: group(ok, (s) => s.businessDate)
          .map(([day, xs]) => ({
            day,
            operations: xs.length,
            gross: money(sum(xs.map((s) => s.subtotal))),
            discount: money(sum(xs.map((s) => s.discountTotal))),
            net: money(sum(xs.map((s) => s.total))),
          }))
          .sort((a, b) => a.day.localeCompare(b.day)),
        byPayment: group(
          ok.flatMap((s) => s.payments.map((p) => ({ ...p, saleId: s.id }))),
          (p) => p.paymentMethodId,
        )
          .map(([id, xs]) => ({
            paymentMethodId: id,
            name: h.paymentMethods.find((m) => m.id === id)?.name ?? '—',
            operations: new Set(xs.map((x) => x.saleId)).size,
            amount: money(sum(xs.map((x) => x.amount))),
          }))
          .sort((a, b) => Number(b.amount) - Number(a.amount)),
        byStaff: group(
          lines.filter((l) => l.staffId),
          (l) => l.staffId!,
        )
          .map(([id, xs]) => ({
            staffId: id,
            name: h.staff.find((m) => m.id === id)?.fullName ?? '—',
            services: xs.filter((l) => l.kind === 'servicio').length,
            productUnits: qty(xs.filter((l) => l.kind === 'producto').reduce((a, l) => a + l.quantity, 0)),
            net: money(sum(xs.map((l) => l.lineTotal))),
            commission: money(
              sum(
                c()
                  .commissions.filter((e) => e.staffId === id && e.entryType === 'devengo' && okIds.has(e.saleId))
                  .map((e) => e.amount),
              ),
            ),
          }))
          .sort((a, b) => Number(b.net) - Number(a.net)),
        byItem: group(lines, (l) => `${l.kind}:${l.itemId ?? l.serviceId}`)
          .map(([, xs]) => ({
            kind: xs[0]!.kind,
            id: (xs[0]!.itemId ?? xs[0]!.serviceId)!,
            name: xs[0]!.description,
            quantity: qty(xs.reduce((a, l) => a + l.quantity, 0)),
            gross: money(sum(xs.map((l) => round2(l.quantity * l.unitPrice)))),
            discount: money(sum(xs.map((l) => l.discount))),
            net: money(sum(xs.map((l) => l.lineTotal))),
            cost:
              xs[0]!.kind === 'producto' && xs.every((l) => l.costTotal !== null)
                ? money(sum(xs.map((l) => l.costTotal!)))
                : null,
          }))
          .sort((a, b) => Number(b.net) - Number(a.net)),
        byBranch: group(ok, (s) => s.branchId)
          .map(([id, xs]) => ({
            branchId: id,
            name: h.branches.find((b) => b.id === id)?.name ?? '—',
            operations: xs.length,
            net: money(sum(xs.map((s) => s.total))),
          }))
          .sort((a, b) => Number(b.net) - Number(a.net)),
      } satisfies SalesReport
    },
    async rotation(query) {
      await io.guard()
      const h = host()
      const ok = c().sales.filter(
        (s) =>
          s.status === 'confirmada' &&
          s.businessDate >= query.from &&
          s.businessDate <= query.to &&
          (!query.branchId || s.branchId === query.branchId),
      )
      return h.items
        .filter((i) => i.kind === 'producto' && i.isActive)
        .map((i): RotationRow => {
          const xs = ok.flatMap((s) => s.lines.filter((l) => l.itemId === i.id).map((l) => ({ ...l, saleId: s.id })))
          const stock = c()
            .balances.filter(
              (b) =>
                b.itemId === i.id &&
                (!query.branchId || h.warehouses.find((w) => w.id === b.warehouseId)?.branchId === query.branchId),
            )
            .reduce((a, b) => a + b.quantity, 0)
          return {
            itemId: i.id,
            itemName: i.name,
            sku: i.sku,
            unitsSold: qty(xs.reduce((a, l) => a + l.quantity, 0)),
            netSales: money(round2(xs.reduce((a, l) => a + l.lineTotal, 0))),
            operations: new Set(xs.map((x) => x.saleId)).size,
            currentStock: qty(stock),
          }
        })
        .sort((a, b) => Number(b.unitsSold) - Number(a.unitsSold) || a.itemName.localeCompare(b.itemName))
    },
    async commissions(query) {
      await io.guard()
      const h = host()
      return c()
        .commissions.filter(
          (e) =>
            e.businessDate >= query.from &&
            e.businessDate <= query.to &&
            (!query.staffId || e.staffId === query.staffId),
        )
        .map((e): CommissionEntryRow => {
          const s = c().sales.find((x) => x.id === e.saleId)!
          return {
            id: e.id,
            businessDate: e.businessDate,
            staffId: e.staffId,
            staffName: h.staff.find((m) => m.id === e.staffId)?.fullName ?? '—',
            saleId: s.id,
            saleNumber: s.number,
            saleStatus: s.status,
            description: s.lines.find((l) => l.lineNo === e.lineNo)?.description ?? '—',
            attentionDate: attentionDateOf(h.appointments.find((x) => x.id === s.appointmentId)?.startsAt),
            entryType: e.entryType,
            appliesTo: e.appliesTo ?? 'servicio',
            ruleName: e.ruleName,
            ruleValidFrom: e.ruleValidFrom,
            rate: String(e.rate),
            baseAmount: money(e.baseAmount),
            amount: money(e.amount),
          }
        })
        .sort(
          (a, b) =>
            a.staffName.localeCompare(b.staffName) ||
            a.businessDate.localeCompare(b.businessDate) ||
            a.saleNumber.localeCompare(b.saleNumber),
        )
    },
  }
}
