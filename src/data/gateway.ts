import type {
  Branch,
  BranchInput,
  ClinicSettings,
  ClinicSettingsInput,
  ImportRun,
  ItemRow,
  PaymentMethod,
  PaymentMethodInput,
  ServiceRow,
  SessionUser,
  StaffMember,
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
    importRuns(): Promise<ImportRun[]>
  }
  /** Verifica la conexión con la fuente de datos. */
  ping(): Promise<void>
}
