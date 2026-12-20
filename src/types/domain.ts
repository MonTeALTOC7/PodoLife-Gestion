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
}

export type ItemKind = 'producto' | 'suministro'
export interface ItemRow {
  id: string
  sku: string | null
  name: string
  kind: ItemKind
  unitName: string
  minStock: string | null
  /** Precio de venta vigente (solo productos). */
  currentPrice: string | null
  isActive: boolean
  fromInitialLoad: boolean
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
