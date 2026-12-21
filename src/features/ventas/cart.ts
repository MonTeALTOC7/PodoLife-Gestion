/**
 * Lógica pura del carrito del punto de venta. Los importes se calculan en centavos enteros para
 * coincidir exactamente con el redondeo de PostgreSQL (numeric(12,2)); el servidor vuelve a
 * validar todo y es la fuente de verdad.
 */
import type { SaleInput, SaleLineKind, SalePaymentInput } from '@/types/domain'

export interface CartLine {
  /** Clave local de la línea (estable mientras se edita el carrito). */
  key: string
  kind: SaleLineKind
  /** Artículo (producto) o servicio. */
  refId: string
  name: string
  quantity: number
  /** Precio unitario en centavos; null = falta definirlo (solo servicios sin tarifa). */
  unitPriceCents: number | null
  /** Precio de catálogo vigente en centavos (referencia). */
  catalogPriceCents: number | null
  /** Técnico (servicio, obligatorio) o vendedor (producto, opcional). */
  staffId: string | null
}

export interface CartPayment {
  key: string
  methodId: string
  /** Importe en centavos (en pago único se usa el total). */
  amountCents: number
  tenderedCents: number | null
  reference: string
}

export type DiscountMode = 'monto' | 'porcentaje'

/** Convierte texto o número decimal a centavos; null si no es un importe válido (≥ 0, 2 decimales). */
export function toCents(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim().replace(/,/g, '')
  if (!/^\d+(\.\d{0,2})?$/.test(text) && !/^\.\d{1,2}$/.test(text)) return null
  const [int, frac = ''] = text.split('.')
  return Number(int || '0') * 100 + Number((frac + '00').slice(0, 2))
}

export const fromCents = (cents: number): number => Math.round(cents) / 100

/** Importe bruto de una línea (cantidad × precio, redondeado a centavos). */
export function lineGrossCents(line: Pick<CartLine, 'quantity' | 'unitPriceCents'>): number {
  return Math.round(line.quantity * (line.unitPriceCents ?? 0))
}

/** Descuento global en centavos a partir del valor que escribe la persona. */
export function discountCents(mode: DiscountMode, value: string, subtotalCents: number): number | null {
  if (!value.trim()) return 0
  if (mode === 'monto') return toCents(value)
  const pct = Number(value.replace(',', '.'))
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null
  return Math.round((subtotalCents * pct) / 100)
}

/**
 * Reparte un descuento global entre las líneas en proporción a su importe bruto (método del
 * mayor residuo): la suma es exacta y ninguna línea recibe más que su propio importe.
 */
export function distributeDiscount(grossCents: readonly number[], totalDiscountCents: number): number[] {
  const subtotal = grossCents.reduce((a, b) => a + b, 0)
  if (totalDiscountCents <= 0 || subtotal <= 0) return grossCents.map(() => 0)
  const discount = Math.min(totalDiscountCents, subtotal)
  const exact = grossCents.map((g) => (g * discount) / subtotal)
  const result = exact.map((x) => Math.floor(x))
  let remaining = discount - result.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (const { i } of order) {
    if (remaining <= 0) break
    if (result[i]! < grossCents[i]!) {
      result[i]! += 1
      remaining -= 1
    }
  }
  return result
}

export interface CartTotals {
  subtotalCents: number
  discountCents: number
  totalCents: number
  lineDiscounts: number[]
}

export function computeTotals(lines: readonly CartLine[], globalDiscountCents: number): CartTotals {
  const gross = lines.map(lineGrossCents)
  const subtotalCents = gross.reduce((a, b) => a + b, 0)
  const discount = Math.min(Math.max(globalDiscountCents, 0), subtotalCents)
  const lineDiscounts = distributeDiscount(gross, discount)
  return { subtotalCents, discountCents: discount, totalCents: subtotalCents - discount, lineDiscounts }
}

/** Pagos efectivos: con un solo medio, su importe es el total de la venta. */
export function effectivePayments(payments: readonly CartPayment[], totalCents: number): CartPayment[] {
  if (payments.length === 1) return [{ ...payments[0]!, amountCents: totalCents }]
  return payments.filter((p) => p.amountCents > 0)
}

export interface CartContext {
  lines: readonly CartLine[]
  payments: readonly CartPayment[]
  totals: CartTotals
  discountReason: string
  /** Medios de pago que exigen referencia. */
  requiresReference: (methodId: string) => boolean
  isCash: (methodId: string) => boolean
}

/** Problemas que impiden cobrar, redactados para la persona usuaria (vacío = se puede cobrar). */
export function cartProblems(ctx: CartContext): string[] {
  const problems: string[] = []
  if (ctx.lines.length === 0) return ['Agregue al menos un servicio o producto.']
  for (const line of ctx.lines) {
    if (line.unitPriceCents === null) problems.push(`Escriba el precio de «${line.name}».`)
    if (line.kind === 'servicio' && !line.staffId) problems.push(`Elija el técnico que atendió «${line.name}».`)
    if (!(line.quantity > 0)) problems.push(`La cantidad de «${line.name}» debe ser mayor que cero.`)
    if (line.kind === 'servicio' && !Number.isInteger(line.quantity))
      problems.push(`La cantidad de «${line.name}» debe ser un número entero.`)
  }
  if (ctx.totals.discountCents > 0 && ctx.discountReason.trim().length < 3)
    problems.push('Indique el motivo del descuento.')
  const payments = effectivePayments(ctx.payments, ctx.totals.totalCents)
  if (ctx.totals.totalCents > 0) {
    if (payments.length === 0) problems.push('Elija cómo paga el cliente.')
    const paid = payments.reduce((a, p) => a + p.amountCents, 0)
    if (paid !== ctx.totals.totalCents) {
      const diff = ctx.totals.totalCents - paid
      problems.push(
        diff > 0
          ? `Faltan C$ ${fromCents(diff).toFixed(2)} por asignar a un medio de pago.`
          : `Los pagos superan el total por C$ ${fromCents(-diff).toFixed(2)}.`,
      )
    }
    for (const p of payments) {
      if (ctx.requiresReference(p.methodId) && !p.reference.trim())
        problems.push('Escriba la referencia del pago con tarjeta o transferencia.')
      if (ctx.isCash(p.methodId) && p.tenderedCents !== null && p.tenderedCents < p.amountCents)
        problems.push('El efectivo recibido es menor que el monto a pagar en efectivo.')
    }
  }
  return [...new Set(problems)]
}

export function buildSaleInput(
  ctx: CartContext & {
    requestId: string
    branchId: string
    warehouseId: string | null
    patientId: string | null
    appointmentId: string | null
    customerName: string
  },
): SaleInput {
  const payments = effectivePayments(ctx.payments, ctx.totals.totalCents)
  return {
    requestId: ctx.requestId,
    branchId: ctx.branchId,
    warehouseId: ctx.lines.some((l) => l.kind === 'producto') ? ctx.warehouseId : null,
    patientId: ctx.patientId,
    appointmentId: ctx.appointmentId,
    customerName: ctx.patientId ? null : ctx.customerName.trim() || null,
    notes: null,
    discountReason: ctx.totals.discountCents > 0 ? ctx.discountReason.trim() : null,
    lines: ctx.lines.map((l, i) => ({
      kind: l.kind,
      itemId: l.kind === 'producto' ? l.refId : null,
      serviceId: l.kind === 'servicio' ? l.refId : null,
      staffId: l.staffId,
      quantity: l.quantity,
      unitPrice: fromCents(l.unitPriceCents ?? 0),
      discount: fromCents(ctx.totals.lineDiscounts[i] ?? 0),
    })),
    payments: payments.map(
      (p): SalePaymentInput => ({
        paymentMethodId: p.methodId,
        amount: fromCents(p.amountCents),
        tendered: ctx.isCash(p.methodId) && p.tenderedCents !== null ? fromCents(p.tenderedCents) : null,
        reference: p.reference.trim() || null,
      }),
    ),
  }
}

/** Contenido de la solicitud sin su identificador: si no cambia, el reintento reutiliza el mismo id. */
export function saleFingerprint(input: SaleInput): string {
  const { requestId: _ignored, ...rest } = input
  return JSON.stringify(rest)
}
