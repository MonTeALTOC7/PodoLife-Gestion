import type {
  Branch,
  BranchInput,
  ClinicSettings,
  ClinicSettingsInput,
  CommissionRule,
  CommissionRuleInput,
  Compensation,
  CompensationInput,
  ImportRun,
  ItemInput,
  ItemRow,
  PaymentMethod,
  PaymentMethodInput,
  ReviewFlag,
  ServiceInput,
  ServiceRow,
  SessionUser,
  StaffInput,
  StaffMember,
  Unit,
  Warehouse,
  WarehouseInput,
} from '@/types/domain'

/**
 * Contrato de acceso a datos. La aplicación solo depende de esta interfaz:
 * - `createSupabaseGateway`: datos reales (Supabase, RLS).
 * - `createQaGateway`: datos ficticios en memoria, exclusivo del modo QA.
 */
export interface CrudRepository<T, I> {
  list(): Promise<T[]>
  create(input: I): Promise<T>
  update(id: string, input: Partial<I>): Promise<T>
  remove(id: string): Promise<void>
}

export interface AuthGateway {
  getSession(): Promise<SessionUser | null>
  onChange(listener: (user: SessionUser | null) => void): () => void
  signIn(email: string, password: string): Promise<SessionUser>
  signOut(): Promise<void>
  /** Verdadero si el usuario autenticado está autorizado (public.app_admins). */
  isAdmin(): Promise<boolean>
}

export interface DataGateway {
  readonly kind: 'supabase' | 'qa'
  readonly auth: AuthGateway
  readonly settings: {
    get(): Promise<ClinicSettings>
    update(input: ClinicSettingsInput): Promise<ClinicSettings>
  }
  readonly branches: CrudRepository<Branch, BranchInput>
  readonly warehouses: CrudRepository<Warehouse, WarehouseInput>
  readonly paymentMethods: CrudRepository<PaymentMethod, PaymentMethodInput>
  readonly catalog: {
    staff(): Promise<StaffMember[]>
    services(): Promise<ServiceRow[]>
    items(): Promise<ItemRow[]>
    units(): Promise<Unit[]>
    importRuns(): Promise<ImportRun[]>
    /** Alta (id null) o edición; devuelve el id. */
    saveItem(id: string | null, input: ItemInput): Promise<string>
    /** Registra el precio de venta vigente desde hoy (nueva versión; no borra el historial). */
    setItemPrice(itemId: string, price: number): Promise<void>
    saveService(id: string | null, input: ServiceInput): Promise<string>
    setServicePrice(serviceId: string, price: number): Promise<void>
    saveStaff(id: string | null, input: StaffInput): Promise<string>
    compensation(staffId: string): Promise<Compensation | null>
    setCompensation(staffId: string, input: CompensationInput): Promise<void>
    commissionRules(): Promise<CommissionRule[]>
    saveCommissionRule(id: string | null, input: CommissionRuleInput): Promise<void>
    reviewFlags(): Promise<ReviewFlag[]>
    resolveReviewFlag(id: string, resolution: 'confirmado' | 'descartado'): Promise<void>
  }
  /**
   * Sincronización entre dispositivos: notifica qué tabla cambió (Supabase Realtime, con RLS).
   * Devuelve la función para cancelar la suscripción.
   */
  subscribe(onChange: (table: string) => void): () => void
  /** Verifica la conexión con la fuente de datos. */
  ping(): Promise<void>
}
