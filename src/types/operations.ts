/**
 * Tipos de las fases 4 y 5: compras, gastos, caja, adelantos y planilla.
 * Los importes viajan como texto decimal (igual que el resto del dominio) para no perder céntimos.
 */
import type { PayMode } from './domain'

export interface Supplier {
  id: string
  name: string
  phone: string | null
  taxId: string | null
  notes: string | null
  isActive: boolean
}

export interface SupplierInput {
  name: string
  phone?: string | null
  taxId?: string | null
  notes?: string | null
  isActive?: boolean
}

export type RecordStatus = 'registrado' | 'anulado'

export interface Expense {
  id: string
  number: string
  branchId: string
  branchName: string
  businessDate: string
  category: string
  description: string
  amount: string
  paymentMethodId: string
  paymentMethodName: string
  reference: string | null
  supplierId: string | null
  supplierName: string | null
  status: RecordStatus
  voidReason: string | null
  createdAt: string
}

export interface ExpenseInput {
  requestId: string
  branchId: string
  businessDate?: string
  category: string
  description: string
  amount: number
  paymentMethodId: string
  reference?: string | null
  supplierId?: string | null
}

/** Categoría de gasto para enterar lo retenido en planilla: no vuelve a contar como gasto. */
export const WITHHOLDING_CATEGORY = 'Retenciones de planilla (INSS/IR)'

/** Gasto reconocido y todavía sin pagar: no mueve dinero hasta que se paga. */
export interface ExpenseObligation {
  id: string
  number: string
  businessDate: string
  dueDate: string | null
  category: string
  description: string
  amount: string
  status: 'pendiente' | 'pagada' | 'anulada'
}

export interface ExpenseObligationInput {
  requestId: string
  businessDate?: string
  dueDate?: string | null
  category: string
  description: string
  amount: number
  supplierId?: string | null
}

export interface ObligationPaymentInput {
  requestId: string
  obligationId: string
  paymentMethodId: string
  branchId: string
  reference?: string | null
}

export interface PurchaseLine {
  lineNo: number
  itemId: string
  itemName: string
  quantity: string
  unitCost: string
  lineTotal: string
}

export interface PurchasePayment {
  id: string
  entryType: 'pago' | 'reversa'
  paymentMethodName: string
  amount: string
  paidOn: string
  reference: string | null
}

export interface Purchase {
  id: string
  number: string
  supplierId: string
  supplierName: string
  branchId: string
  warehouseId: string
  warehouseName: string
  businessDate: string
  invoiceRef: string | null
  notes: string | null
  total: string
  paid: string
  balance: string
  status: 'registrada' | 'anulada'
  voidReason: string | null
  lines: PurchaseLine[]
  payments: PurchasePayment[]
}

export interface PurchaseInput {
  requestId: string
  supplierId: string
  warehouseId: string
  businessDate?: string
  invoiceRef?: string | null
  notes?: string | null
  lines: { itemId: string; quantity: number; unitCost: number }[]
  payments: { paymentMethodId: string; amount: number; reference?: string | null }[]
}

export interface PurchasePaymentInput {
  requestId: string
  purchaseId: string
  paymentMethodId: string
  amount: number
  reference?: string | null
}

export interface PurchasesExpensesReport {
  expensesTotal: string
  expensesCount: number
  purchasesTotal: string
  purchasesCount: number
  byCategory: { category: string; count: number; amount: string }[]
  bySupplier: { supplier: string; count: number; amount: string }[]
  payables: { purchaseId: string; number: string; supplier: string; date: string; total: string; balance: string }[]
}

export type CashFlowSource =
  | 'venta'
  | 'anulacion_venta'
  | 'gasto'
  | 'anulacion_gasto'
  | 'pago_compra'
  | 'reversa_compra'
  | 'ingreso_manual'
  | 'egreso_manual'
  | 'adelanto'
  | 'anulacion_adelanto'
  | 'pago_planilla'

export interface CashSummary {
  openingCash: string
  cashIn: string
  cashOut: string
  expectedCash: string
  byMethod: { method: string; kind: string; in: string; out: string; net: string }[]
  /** Totales por tipo de medio (efectivo, tarjeta, transferencia…). */
  byKind: { kind: string; in: string; out: string; net: string }[]
  bySource: { source: CashFlowSource; count: number; amount: string }[]
}

export interface CashSession {
  id: string
  number: string
  branchId: string
  branchName: string
  status: 'abierta' | 'cerrada'
  openedAt: string
  openingCash: string
  closedAt: string | null
  expectedCash: string | null
  countedCash: string | null
  difference: string | null
  notes: string | null
  /** Resumen congelado al cerrar (null mientras está abierta). */
  summary: CashSummary | null
  /** Cómo se cerró: «normal» (cuadrada) o «excepcional» (con diferencia autorizada). Null en cierres históricos. */
  closeKind: 'normal' | 'excepcional' | null
}

/** Billete o moneda del conteo por denominaciones. */
export interface Denomination {
  value: number
  qty: number
}

export type CashCountStatus = 'cuadra' | 'reconteo_requerido' | 'pendiente_autorizacion'

export interface CashCountInput {
  requestId: string
  sessionId: string
  countedCash: number
  denominations?: Denomination[] | null
  justification?: string | null
}

export interface CashCountResult {
  attemptNo: number
  expectedCash: string
  countedCash: string
  difference: string
  status: CashCountStatus
}

export interface CashCountAttempt {
  attemptNo: number
  countedCash: string
  expectedCash: string
  difference: string
  denominations: Denomination[] | null
  justification: string | null
  countedBy: string | null
  countedAt: string
}

export interface CashAlert {
  sessionId: string
  number: string
  /** «inconsistencia»: el saldo calculado era negativo; no es dinero que sobra. */
  kind: 'faltante' | 'sobrante' | 'inconsistencia'
  amount: string
  status: 'pendiente' | 'autorizada' | 'resuelta'
  createdAt: string
  detail: string | null
}

export interface CashAuditEvent {
  event: string
  at: string
  actor: string | null
  detail: Record<string, unknown>
}

/** Conteos, responsables, autorización y bitácora de una caja. La alerta y la bitácora solo las ve un administrador. */
export interface CashSessionDetail {
  openedBy: string | null
  closedBy: string | null
  authorizedBy: string | null
  authorizedAt: string | null
  closeKind: 'normal' | 'excepcional' | null
  exceptionNote: string | null
  finalDenominations: Denomination[] | null
  /** Autorizó quien participó en el arqueo por no haber otro administrador (procedimiento excepcional). */
  selfAuthorized: boolean
  /** Cómo puede autorizar quien consulta una caja abierta; null si no autoriza o ya cerró. */
  authorizationMode: 'independiente' | 'requiere_otro' | 'unico_administrador' | null
  attempts: CashCountAttempt[]
  alert: Pick<CashAlert, 'kind' | 'amount' | 'status' | 'createdAt'> | null
  audit: CashAuditEvent[] | null
}

/** Origen o destino de un movimiento manual de efectivo. */
export type CashMovementCategory =
  | 'aporte_propietario'
  | 'traslado_entrada'
  | 'otro_ingreso'
  | 'retiro_propietario'
  | 'traslado_salida'
  | 'otro_egreso'

export interface CashMovementInput {
  requestId: string
  sessionId: string
  kind: 'ingreso' | 'egreso'
  amount: number
  reason: string
  category?: CashMovementCategory | null
}

export interface Advance {
  id: string
  number: string
  staffId: string
  staffName: string
  branchId: string
  businessDate: string
  amount: string
  balance: string
  paymentMethodName: string
  reference: string | null
  notes: string | null
  status: RecordStatus
  voidReason: string | null
}

export interface AdvanceInput {
  requestId: string
  staffId: string
  branchId: string
  amount: number
  paymentMethodId: string
  reference?: string | null
  notes?: string | null
}

export interface PayrollPreviewRow {
  staffId: string
  staffName: string
  roleTitle: string | null
  monthlyBaseSalary: string | null
  salaryDayDivisor: number | null
  days: string | null
  ordinary: string | null
  /** Modalidad de pago vigente (null si la persona no tiene salario registrado). */
  payMode: PayMode | null
  commissions: string
  /** Comisiones devengadas en el período, por servicios y por productos. */
  commissionsServices: string
  commissionsProducts: string
  /** Comisiones de períodos anteriores todavía no liquidadas (incluye reversas). */
  commissionsPrior: string
  advancesPending: string
  alreadyPaid: boolean
  attendance: AttendanceCounts
}

export type AttendanceStatus =
  | 'trabajado'
  | 'falta'
  | 'permiso_con_goce'
  | 'permiso_sin_goce'
  | 'incapacidad'
  | 'vacaciones'
  | 'feriado'
  | 'descanso'

/** Días programados según horario y anotaciones vigentes del período, por tipo. */
export type AttendanceCounts = { scheduled: number } & Partial<Record<AttendanceStatus, number>>

export interface AttendanceSheetRow {
  staffId: string
  staffName: string
  /** Fechas programadas según el horario semanal. */
  scheduled: string[]
  /** Períodos con planilla aprobada: no admiten cambios. */
  locked: { from: string; to: string }[]
  entries: { date: string; status: AttendanceStatus; note: string | null }[]
}

export type PayrollFrequency = 'semanal' | 'quincenal' | 'mensual' | 'personalizado'

/** Reporte gerencial: dinero que se movió, resultado generado y saldos pendientes. */
export interface ManagementReport {
  flows: { concept: string; method: string; kind: string; amount: string }[]
  results: {
    sales: string
    productCost: string
    suppliesCost: string
    expenses: string
    salaries: string
    commissions: string
    purchases: string
    /** Salidas de inventario sin costo registrado: el resultado queda incompleto. */
    linesWithoutCost: number
  }
  pending: {
    payables: string
    salaries: string
    advances: string
    commissions: string
    uncollectedVisits: number
    /** Gastos reconocidos sin pagar. */
    obligations: string
    /** INSS/IR retenidos y todavía no enterados. */
    withholdings: string
  }
}

export interface PayrollLineInput {
  staffId: string
  days: number
  extras?: number
  extrasNote?: string | null
  bonus?: number
  bonusNote?: string | null
  otherDeductions?: number
  otherDeductionsNote?: string | null
  advanceDeduction?: number
  /** Cuota de préstamo descontada (requiere concepto). */
  loan?: number
  loanNote?: string | null
  inss?: number
  ir?: number
}

export interface PayrollInput {
  requestId: string
  periodStart: string
  periodEnd: string
  frequency?: PayrollFrequency
  notes?: string | null
  lines: PayrollLineInput[]
}

export interface PayrollLine {
  id: string
  slipNumber: string
  staffId: string
  staffName: string
  roleTitle: string | null
  periodStart: string
  periodEnd: string
  monthlyBaseSalary: string
  salaryDayDivisor: number
  days: string
  ordinaryAmount: string
  payMode: PayMode | null
  commissionsAmount: string
  commissionsServices: string
  commissionsProducts: string
  commissionsPrior: string
  extrasAmount: string
  extrasNote: string | null
  bonusAmount: string
  bonusNote: string | null
  /** Asistencia al aprobar; null en planillas anteriores. */
  attendance: AttendanceCounts | null
  advancesAmount: string
  loanAmount: string
  loanNote: string | null
  inssAmount: string
  irAmount: string
  otherDeductions: string
  otherDeductionsNote: string | null
  grossAmount: string
  deductionsAmount: string
  netAmount: string
  paid: string
  payments: { id: string; paymentMethodName: string; amount: string; paidOn: string; reference: string | null }[]
}

export interface PayrollRun {
  id: string
  number: string
  periodStart: string
  periodEnd: string
  frequency: PayrollFrequency | null
  status: 'aprobada' | 'anulada'
  grossTotal: string
  deductionsTotal: string
  netTotal: string
  notes: string | null
  approvedAt: string
  voidReason: string | null
  lines: PayrollLine[]
}

export interface PayrollPaymentInput {
  requestId: string
  lineId: string
  paymentMethodId: string
  amount: number
  branchId: string
  reference?: string | null
}

/** Comisión liquidada en un comprobante, con la venta que la generó. */
export interface PayrollLineCommission {
  id: string
  businessDate: string
  saleId: string
  saleNumber: string
  description: string | null
  appliesTo: 'servicio' | 'producto'
  entryType: 'devengo' | 'reversa'
  ruleName: string
  rate: string
  baseAmount: string
  amount: string
  /** Venta de un período anterior al del comprobante. */
  priorPeriod: boolean
}

/** Rentabilidad: costo real reconocido (inventario), no el costo teórico de fabricación. */
export interface ProfitabilityProduct {
  itemId: string
  sku: string | null
  name: string
  isManufactured: boolean
  units: string
  net: string
  cost: string | null
  linesWithoutCost: number
  /** Venta neta de las líneas sin costo reconocido. */
  netWithoutCost: string
  /** Nulo si alguna línea no tiene costo reconocido: no se presenta un margen incompleto como real. */
  margin: string | null
  commissions: string
  contribution: string | null
  currentPrice: string | null
  /** Costo de referencia principal (fabricación si es de fabricación propia; si no, adquisición). */
  referenceCost: string | null
  referenceCostKind: 'fabricacion' | 'adquisicion' | null
  wholesalePrice: string | null
  /** Costo de fabricación vigente, independiente del de adquisición. */
  manufacturingCost: string | null
  /** Costo de adquisición vigente, independiente del de fabricación. */
  acquisitionCost: string | null
  stockQuantity: string | null
  /** Costo promedio real del inventario (ponderado); no cambia por los costos de referencia. */
  stockAvgCost: string | null
}

export interface ProfitabilityService {
  serviceId: string
  name: string
  category: string | null
  count: number
  net: string
  commissions: string
  contribution: string
}

export type CostCatalogRow = Pick<
  ProfitabilityProduct,
  | 'itemId'
  | 'sku'
  | 'name'
  | 'isManufactured'
  | 'currentPrice'
  | 'referenceCost'
  | 'referenceCostKind'
  | 'wholesalePrice'
  | 'manufacturingCost'
  | 'acquisitionCost'
  | 'stockQuantity'
  | 'stockAvgCost'
>

/**
 * Resumen del período. Si alguna venta o consumo no tiene costo reconocido (`complete` falso), margen
 * comercial, contribución y resultado final son nulos y `knownMargin` informa solo lo que tiene costo.
 */
export interface ProfitabilitySummary {
  salesNet: string
  productsNet: string
  servicesNet: string
  productsCost: string
  suppliesCost: string
  /** Costo de inventario reconocido: productos vendidos + insumos consumidos (promedio ponderado). */
  inventoryCost: string
  linesWithoutCost: number
  netWithoutCost: string
  suppliesWithoutCost: number
  complete: boolean
  commissions: string
  expenses: string
  salaries: string
  /** Venta neta − costo de inventario. */
  commercialMargin: string | null
  /** Margen comercial − comisiones. */
  contribution: string | null
  /** Contribución − gastos − salarios. */
  finalResult: string | null
  /** Margen de lo que sí tiene costo reconocido (parcial). */
  knownMargin: string
}

export interface ProfitabilityReport {
  summary: ProfitabilitySummary
  products: ProfitabilityProduct[]
  services: ProfitabilityService[]
  catalog: CostCatalogRow[]
}

export interface ItemCostInput {
  itemId: string
  validFrom: string
  costKind: 'fabricacion' | 'adquisicion'
  unitCost: number
  wholesalePrice?: number | null
  notes?: string | null
  /** Clasificación del producto, guardada en la misma transacción que el costo. Omitida: no cambia. */
  isManufactured?: boolean | null
}

export interface ItemCostVersion {
  id: string
  validFrom: string
  costKind: 'fabricacion' | 'adquisicion'
  unitCost: string
  wholesalePrice: string | null
  notes: string | null
}
