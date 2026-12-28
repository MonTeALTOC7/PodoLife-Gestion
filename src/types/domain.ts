/** Tipos de dominio compartidos por la interfaz y las fuentes de datos. */

export interface ClinicSettings {
  tradeName: string
  legalName: string | null
  taxId: string | null
  phone: string | null
  email: string | null
  address: string | null
  receiptFooter: string | null
  currencyCode: 'NIO'
  timeZone: 'America/Managua'
  updatedAt: string
}

export type ClinicSettingsInput = Pick<
  ClinicSettings,
  'tradeName' | 'legalName' | 'taxId' | 'phone' | 'email' | 'address' | 'receiptFooter'
>

export interface Branch {
  id: string
  code: string
  name: string
  address: string | null
  phone: string | null
  isActive: boolean
}
export type BranchInput = Omit<Branch, 'id'>

export type WarehousePurpose = 'venta' | 'clinico' | 'general'
export interface Warehouse {
  id: string
  branchId: string
  code: string
  name: string
  purpose: WarehousePurpose
  isActive: boolean
}
export type WarehouseInput = Omit<Warehouse, 'id'>

export type PaymentMethodKind = 'efectivo' | 'tarjeta' | 'transferencia' | 'billetera' | 'otro'
export interface PaymentMethod {
  id: string
  code: string
  name: string
  kind: PaymentMethodKind
  requiresReference: boolean
  sortOrder: number
  isActive: boolean
}
export type PaymentMethodInput = Omit<PaymentMethod, 'id'>

export interface StaffMember {
  id: string
  fullName: string
  roleTitle: string | null
  isTechnician: boolean
  isActive: boolean
  phone: string | null
  hireDate: string | null
  /** Hay base salarial vigente registrada (el monto no se expone en listados). */
  hasBaseSalary: boolean
  fromInitialLoad: boolean
  /** Identificador estable de la carga inicial (null = creado en la aplicación). */
  sourceKey: string | null
}

export interface StaffInput {
  fullName: string
  roleTitle: string | null
  isTechnician: boolean
  isActive: boolean
  phone?: string | null
  hireDate?: string | null
}

/** Base salarial vigente de una persona (solo se consulta al editarla). */
export interface Compensation {
  validFrom: string
  monthlyBaseSalary: string | null
  salaryDayDivisor: number
  payMode: PayMode
}

/** Modalidad de pago: solo salario, salario más comisiones o solo comisiones. */
export type PayMode = 'fijo' | 'salario_comision' | 'solo_comision'

export const PAY_MODE_LABEL: Record<PayMode, string> = {
  fijo: 'Salario fijo (sin comisiones)',
  salario_comision: 'Salario más comisiones',
  solo_comision: 'Solo comisiones',
}

export interface CompensationInput {
  monthlyBaseSalary: number | null
  salaryDayDivisor: number
  /** Por defecto, salario más comisiones. */
  payMode?: PayMode
  /** Inicio de la vigencia (AAAA-MM-DD); por defecto, hoy. Nunca anterior a hoy. */
  validFrom?: string
}

/** Versión de un valor con vigencia (precio, tarifa o salario). */
export interface EffectiveVersion {
  validFrom: string
  /** Importe exacto de la base de datos; null = pendiente (solo salarios). */
  value: string | null
  notes: string | null
}

export type VersionedTarget = 'item' | 'service' | 'salary'

export interface ServiceRow {
  id: string
  name: string
  categoryId: string | null
  categoryName: string | null
  description: string | null
  /** Técnicos habilitados para atender el servicio. */
  staffIds: string[]
  durationMinutes: number | null
  /** Tarifa vigente; null = pendiente de definir. */
  currentPrice: string | null
  isActive: boolean
  fromInitialLoad: boolean
  sourceKey: string | null
}

export interface ServiceInput {
  name: string
  durationMinutes: number | null
  isActive: boolean
  categoryId?: string | null
  description?: string | null
}

export interface ServiceCategory {
  id: string
  name: string
}

export type ItemKind = 'producto' | 'suministro'
export interface ItemRow {
  id: string
  sku: string | null
  name: string
  kind: ItemKind
  unitName: string
  minStock: string | null
  unitCode: string
  /** Precio de venta vigente (solo productos). */
  currentPrice: string | null
  isActive: boolean
  fromInitialLoad: boolean
  sourceKey: string | null
}

export interface ItemInput {
  name: string
  sku: string | null
  kind: ItemKind
  unitCode: string
  minStock: number | null
  isActive: boolean
}

export interface Unit {
  code: string
  name: string
}

export type CommissionTarget = 'servicio' | 'producto' | 'equipo'

export interface CommissionRule {
  id: string
  name: string
  appliesTo: CommissionTarget
  /** Fracción (0.2 = 20 %), como texto exacto de la base de datos. */
  rate: string
  serviceId: string | null
  serviceName: string | null
  /** Excepción por producto (solo reglas de productos). */
  itemId: string | null
  itemName: string | null
  /** Regla individual de un empleado (null = general). */
  staffId: string | null
  staffName: string | null
  validFrom: string
  validTo: string | null
  notes: string | null
  isActive: boolean
  fromInitialLoad: boolean
  sourceKey: string | null
}

export interface CommissionRuleInput {
  name: string
  appliesTo: CommissionTarget
  rate: number
  serviceId: string | null
  itemId?: string | null
  staffId?: string | null
  validFrom: string
  validTo?: string | null
  notes: string | null
  isActive: boolean
}

export type ReviewEntity = 'item' | 'service' | 'staff' | 'commission' | 'general'
export type ReviewReason = 'ausente' | 'conflicto' | 'variable' | 'inferido' | 'observado'

/** Campo de catálogo pendiente tras la carga inicial (dato ausente o contradictorio en la fuente). */
export interface ReviewFlag {
  id: string
  entity: ReviewEntity
  entityKey: string | null
  field: string
  reason: ReviewReason
  message: string
  observed: number[]
  resolvedAt: string | null
  resolution: 'valor' | 'confirmado' | 'descartado' | null
}

export interface ImportRun {
  id: string
  sourceName: string
  createdAt: string
  summary: Record<string, { received: number; inserted: number; updated: number; kept_user_edits: number }>
}

export interface SessionUser {
  id: string
  email: string
}

// ── Fase 2: pacientes y agenda ──────────────────────────────────────────────

export interface Patient {
  id: string
  code: string
  fullName: string
  phone: string | null
  phoneAlt: string | null
  email: string | null
  nationalId: string | null
  birthDate: string | null
  address: string | null
  notes: string | null
  whatsappConsent: boolean
  isActive: boolean
  createdAt: string
}

export type PatientInput = Omit<Patient, 'id' | 'code' | 'createdAt'>

export type AppointmentStatus = 'programada' | 'confirmada' | 'en_atencion' | 'finalizada' | 'cancelada' | 'no_asistio'
export type AppointmentChannel = 'presencial' | 'telefono' | 'whatsapp' | 'otro'

/** Estados que ocupan el horario del técnico. */
export const OCCUPYING_STATUSES: readonly AppointmentStatus[] = [
  'programada',
  'confirmada',
  'en_atencion',
  'finalizada',
]

export interface Appointment {
  id: string
  branchId: string
  branchName: string
  staffId: string
  staffName: string
  patientId: string
  patientName: string
  patientCode: string
  patientPhone: string | null
  whatsappConsent: boolean
  serviceId: string
  serviceName: string
  /** Instantes ISO 8601 (UTC). */
  startsAt: string
  endsAt: string
  status: AppointmentStatus
  channel: AppointmentChannel
  notes: string | null
  outsideSchedule: boolean
  statusReason: string | null
  /** Versión para concurrencia optimista entre dispositivos. */
  version: number
}

export type AppointmentEventKind =
  | 'creada'
  | 'confirmada'
  | 'reprogramada'
  | 'iniciada'
  | 'finalizada'
  | 'cancelada'
  | 'no_asistio'
  | 'editada'

export interface AppointmentEvent {
  id: number
  appointmentId: string
  event: AppointmentEventKind
  fromStatus: AppointmentStatus | null
  toStatus: AppointmentStatus | null
  reason: string | null
  details: Record<string, unknown>
  createdAt: string
}

export interface AvailabilityIssue {
  code: string
  message: string
  /** true: impide agendar; false: requiere confirmación (sobreturno). */
  blocking: boolean
}

export interface AvailabilityQuery {
  staffId: string
  branchId: string
  serviceId: string
  patientId: string | null
  startsAt: string
  endsAt: string
  excludeId?: string | null
}

export interface ScheduleAppointmentInput {
  patientId: string
  serviceId: string
  staffId: string
  branchId: string
  startsAt: string
  /** null = duración del servicio. */
  durationMinutes: number | null
  channel: AppointmentChannel
  notes: string | null
  /** Acepta avisos no bloqueantes (fuera de jornada, descanso, paciente ocupado). */
  force: boolean
  /** Identificador de la solicitud: un reintento no duplica la cita. */
  requestId: string
}

export interface RescheduleInput {
  startsAt: string
  staffId: string
  branchId: string
  durationMinutes: number
  reason: string | null
  force: boolean
}

/** Jornada semanal (1 = lunes … 7 = domingo), horas HH:MM. */
export interface ScheduleBlock {
  id: string
  staffId: string
  branchId: string
  weekday: number
  startTime: string
  endTime: string
  breakStart: string | null
  breakEnd: string | null
}
export type ScheduleBlockInput = Omit<ScheduleBlock, 'id'>

export type TimeOffKind = 'vacaciones' | 'permiso' | 'incapacidad' | 'capacitacion' | 'otro'
export interface TimeOff {
  id: string
  staffId: string
  startsAt: string
  endsAt: string
  kind: TimeOffKind
  notes: string | null
}
export type TimeOffInput = Omit<TimeOff, 'id'>

export interface ReminderSettings {
  enabled: boolean
  offsetsMinutes: number[]
  whatsappTemplate: string
  countryCode: string
}

export type ReminderStatus = 'pendiente' | 'enviado' | 'descartado' | 'anulado'
export interface Reminder {
  id: string
  appointmentId: string
  offsetMinutes: number
  dueAt: string
  status: ReminderStatus
  channel: 'whatsapp' | 'llamada' | 'otro' | null
  handledAt: string | null
  appointment: Appointment
}

// ── Fase 3: inventario, ventas y reportes ───────────────────────────────────

/** Estado del costo de un saldo: valorado (costo verificable), pendiente o sin existencia. */
export type CostStatus = 'sin_existencia' | 'valorado' | 'pendiente'

/** Existencia de un artículo en un almacén (incluye artículos aún sin conteo inicial). */
export interface StockRow {
  itemId: string
  itemName: string
  sku: string | null
  kind: ItemKind
  unitName: string
  warehouseId: string
  warehouseName: string
  branchId: string
  branchName: string
  /** Cantidades e importes como texto decimal exacto de la base de datos. */
  quantity: string
  minStock: string | null
  avgUnitCost: string | null
  costStatus: CostStatus
  stockValue: string | null
  salePrice: string | null
  /** El artículo tiene al menos un movimiento en este almacén (conteo inicial registrado). */
  counted: boolean
  nearestExpiry: string | null
}

export type InventoryDocumentKind =
  | 'apertura'
  | 'entrada'
  | 'consumo'
  | 'salida'
  | 'ajuste'
  | 'merma'
  | 'devolucion_proveedor'
  | 'transferencia'
  | 'venta'
  | 'anulacion_venta'

export type InventorySubtype = 'danado' | 'vencido' | 'perdido' | 'conteo' | 'correccion'

export interface InventoryLineInput {
  itemId: string
  /** Entradas y salidas: cantidad positiva. */
  quantity?: number
  /** Ajuste por conteo físico: existencia contada. */
  counted?: number
  /** Costo de adquisición verificable (solo entradas); null = no disponible. */
  unitCost?: number | null
}

export interface InventoryDocumentInput {
  /** Identificador de la solicitud, generado al abrir el formulario y reutilizado en reintentos. */
  requestId: string
  kind: Exclude<InventoryDocumentKind, 'venta' | 'anulacion_venta'>
  warehouseId: string
  targetWarehouseId?: string | null
  subtype?: InventorySubtype | null
  reason?: string | null
  reference?: string | null
  notes?: string | null
  lines: InventoryLineInput[]
}

export interface MovementRow {
  id: number
  businessDate: string
  createdAt: string
  documentNumber: string
  kind: InventoryDocumentKind
  subtype: InventorySubtype | null
  reason: string | null
  reference: string | null
  saleNumber: string | null
  itemId: string
  itemName: string
  itemKind: ItemKind
  warehouseId: string
  warehouseName: string
  quantityIn: string | null
  quantityOut: string | null
  unitCost: string | null
  balanceAfter: string
}

export interface KardexRow {
  id: number
  businessDate: string
  createdAt: string
  documentNumber: string
  kind: InventoryDocumentKind
  subtype: InventorySubtype | null
  reason: string | null
  reference: string | null
  saleNumber: string | null
  warehouseName: string
  /** Positiva = entrada, negativa = salida. */
  quantity: string
  unitCost: string | null
  balance: string
}

export interface Kardex {
  opening: string
  entries: string
  exits: string
  closing: string
  rows: KardexRow[]
}

export type SaleLineKind = 'producto' | 'servicio'

export interface SaleLineInput {
  kind: SaleLineKind
  itemId?: string | null
  serviceId?: string | null
  /** Servicio: técnico responsable (obligatorio). Producto: vendedor (opcional). */
  staffId: string | null
  quantity: number
  unitPrice: number
  discount: number
}

export interface SalePaymentInput {
  paymentMethodId: string
  amount: number
  /** Efectivo recibido (solo efectivo). */
  tendered?: number | null
  reference?: string | null
}

export interface SaleInput {
  /** Identificador del cobro: un reintento o doble clic no duplica la venta. */
  requestId: string
  branchId: string
  warehouseId: string | null
  patientId: string | null
  appointmentId: string | null
  customerName: string | null
  notes: string | null
  discountReason: string | null
  lines: SaleLineInput[]
  payments: SalePaymentInput[]
}

export type SaleStatus = 'confirmada' | 'anulada'

export interface SaleLine {
  lineNo: number
  kind: SaleLineKind
  itemId: string | null
  serviceId: string | null
  description: string
  staffId: string | null
  staffName: string | null
  quantity: string
  catalogPrice: string | null
  unitPrice: string
  discount: string
  lineTotal: string
}

export interface SalePayment {
  lineNo: number
  paymentMethodId: string
  methodName: string
  methodKind: PaymentMethodKind
  amount: string
  tendered: string | null
  reference: string | null
}

export interface SaleSummary {
  id: string
  number: string
  status: SaleStatus
  branchId: string
  branchName: string
  patientId: string | null
  patientName: string | null
  customerName: string | null
  appointmentId: string | null
  total: string
  businessDate: string
  soldAt: string
}

export interface Sale extends SaleSummary {
  warehouseId: string | null
  subtotal: string
  discountTotal: string
  paidTotal: string
  changeTotal: string
  discountReason: string | null
  notes: string | null
  voidedAt: string | null
  voidReason: string | null
  lines: SaleLine[]
  payments: SalePayment[]
}

export interface SalesQuery {
  from: string
  to: string
  text?: string
  patientId?: string
  status?: SaleStatus | 'todas'
}

export interface SalesReport {
  summary: {
    operations: number
    gross: string
    discount: string
    net: string
    averageTicket: string
    productsNet: string
    servicesNet: string
    /** null = costo pendiente en alguna línea: no se calcula utilidad. */
    productCost: string | null
    productLinesWithoutCost: number
    voidedOperations: number
    voidedTotal: string
  }
  byDay: { day: string; operations: number; gross: string; discount: string; net: string }[]
  byPayment: { paymentMethodId: string; name: string; operations: number; amount: string }[]
  byStaff: {
    staffId: string
    name: string
    services: number
    productUnits: string
    net: string
    commission: string
  }[]
  byItem: {
    kind: SaleLineKind
    id: string
    name: string
    quantity: string
    gross: string
    discount: string
    net: string
    cost: string | null
  }[]
  byBranch: { branchId: string; name: string; operations: number; net: string }[]
}

export interface RotationRow {
  itemId: string
  itemName: string
  sku: string | null
  unitsSold: string
  netSales: string
  operations: number
  currentStock: string
}

export interface CommissionEntryRow {
  id: string
  businessDate: string
  staffId: string
  staffName: string
  saleId: string
  saleNumber: string
  saleStatus: SaleStatus
  description: string
  /**
   * Fecha (clínica) de la atención cobrada, si la venta nació de una cita. La comisión se reconoce
   * en `businessDate` (fecha efectiva del cobro); esta fecha solo conserva el vínculo con la atención.
   */
  attentionDate: string | null
  entryType: 'devengo' | 'reversa'
  /** Comisión por servicio o por producto. */
  appliesTo: 'servicio' | 'producto'
  ruleName: string
  ruleValidFrom: string
  rate: string
  baseAmount: string
  amount: string
}
