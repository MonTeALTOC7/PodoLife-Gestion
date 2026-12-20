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
}

/** Base salarial vigente de una persona (solo se consulta al editarla). */
export interface Compensation {
  validFrom: string
  monthlyBaseSalary: string | null
  salaryDayDivisor: number
}

export interface CompensationInput {
  monthlyBaseSalary: number | null
  salaryDayDivisor: number
}

export interface ServiceRow {
  id: string
  name: string
  categoryName: string | null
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
  validFrom: string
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
