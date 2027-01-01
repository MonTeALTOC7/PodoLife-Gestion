import type {
  Access,
  AppUser,
  AssignUserInput,
  CreateUserInput,
  PatientNote,
  PatientNoteInput,
  Permission,
} from '@/types/access'
import type { ItemCostInput, ItemCostVersion, PayrollLineCommission, ProfitabilityReport } from '@/types/operations'
import type {
  Advance,
  AdvanceInput,
  AttendanceSheetRow,
  AttendanceStatus,
  ManagementReport,
  CashAlert,
  CashCountInput,
  CashCountResult,
  CashMovementInput,
  CashSessionDetail,
  CashSession,
  CashSummary,
  Expense,
  ExpenseInput,
  ExpenseObligation,
  ExpenseObligationInput,
  ObligationPaymentInput,
  PayrollInput,
  PayrollPaymentInput,
  PayrollPreviewRow,
  PayrollRun,
  Purchase,
  PurchaseInput,
  PurchasePaymentInput,
  PurchasesExpensesReport,
  Supplier,
  SupplierInput,
} from '@/types/operations'
import type {
  CommissionEntryRow,
  InventoryDocumentInput,
  Kardex,
  MovementRow,
  RotationRow,
  Sale,
  SaleInput,
  SalesQuery,
  SalesReport,
  SaleSummary,
  StockRow,
  Appointment,
  AppointmentChannel,
  AppointmentEvent,
  AppointmentStatus,
  AvailabilityIssue,
  AvailabilityQuery,
  EffectiveVersion,
  Patient,
  PatientInput,
  Reminder,
  ReminderSettings,
  RescheduleInput,
  ScheduleAppointmentInput,
  ScheduleBlock,
  ScheduleBlockInput,
  ServiceCategory,
  TimeOff,
  TimeOffInput,
  VersionedTarget,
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
  /** Verdadero si el usuario autenticado es administrador (public.app_admins). */
  isAdmin(): Promise<boolean>
  /** Perfil y permisos efectivos del usuario autenticado (null si no tiene perfil activo). */
  access(): Promise<Access | null>
  /** Envía el enlace de recuperación; `redirectTo` es la ruta /restablecer de la aplicación. */
  requestPasswordReset(email: string, redirectTo: string): Promise<void>
  /** Cambia la contraseña del usuario autenticado (o en sesión de recuperación). */
  updatePassword(newPassword: string): Promise<void>
  /** Cierra la sesión en los demás dispositivos y conserva la actual. */
  signOutOthers(): Promise<void>
  /** Notifica cuando se abre un enlace de recuperación de contraseña. */
  onPasswordRecovery(listener: () => void): () => void
}

/** Rango de instantes ISO [from, to). */
export interface InstantRange {
  from: string
  to: string
}

export interface PatientSearch {
  text: string
  status: 'activos' | 'inactivos' | 'todos'
  offset: number
  limit: number
}

export interface PatientCounts {
  active: number
  whatsapp: number
  noPhone: number
  inactive: number
}

export interface PatientsGateway {
  /** Todos los pacientes (lectura por páginas: sin el corte de 1000 filas de la API). */
  list(): Promise<Patient[]>
  /** Búsqueda en el servidor, ordenada por nombre, con página y total de coincidencias. */
  search(query: PatientSearch): Promise<{ rows: Patient[]; total: number }>
  /** Conteos para el panel de pacientes, calculados en el servidor. */
  counts(): Promise<PatientCounts>
  get(id: string): Promise<Patient>
  /** Alta (id null) o edición; devuelve el id. */
  save(id: string | null, input: PatientInput): Promise<string>
  /** Historial de citas del paciente (más recientes primero). */
  appointments(patientId: string): Promise<Appointment[]>
  /** Notas clínicas (observaciones, seguimiento, recomendaciones); exige permiso clínico. */
  notes(patientId: string): Promise<PatientNote[]>
  addNote(input: PatientNoteInput): Promise<string>
}

/** Administración de usuarios y perfiles (solo administrador). */
export interface UsersGateway {
  list(): Promise<AppUser[]>
  /** Crea la cuenta y su perfil (lo ejecuta el servidor; no hay registro público). Solo administrador. */
  create(input: CreateUserInput): Promise<void>
  /** Asigna o cambia el perfil de una cuenta que ya existe. */
  assign(input: AssignUserInput): Promise<void>
  /** `loginUpdated` es falso si se cortó el acceso a los datos pero no se pudo cambiar el inicio de sesión. */
  setActive(userId: string, active: boolean): Promise<{ loginUpdated: boolean }>
  /** Permisos individuales: el conjunto completo que debe tener, o null para volver a la plantilla del perfil. */
  setPermissions(userId: string, permissions: readonly Permission[] | null): Promise<void>
}

export interface PendingChargesQuery {
  /** Instantes ISO: desde (inclusive) y antes de (exclusivo). */
  from: string
  before: string
  limit: number
}

export interface AgendaGateway {
  appointments(range: InstantRange): Promise<Appointment[]>
  appointment(id: string): Promise<Appointment>
  /**
   * Atenciones finalizadas antes de `before` (y desde `from`) sin venta confirmada, las más recientes
   * primero. Consulta acotada: como máximo `limit` filas, con el total exacto de pendientes del rango.
   */
  pendingCharges(query: PendingChargesQuery): Promise<{ rows: Appointment[]; total: number }>
  events(appointmentId: string): Promise<AppointmentEvent[]>
  /** Avisos de disponibilidad calculados por PostgreSQL. */
  check(query: AvailabilityQuery): Promise<AvailabilityIssue[]>
  schedule(input: ScheduleAppointmentInput): Promise<string>
  /** Devuelven la nueva versión de la cita. */
  reschedule(id: string, version: number, input: RescheduleInput): Promise<number>
  setStatus(id: string, version: number, status: AppointmentStatus, reason: string | null): Promise<number>
  updateDetails(id: string, version: number, channel: AppointmentChannel, notes: string | null): Promise<number>
  schedules(): Promise<ScheduleBlock[]>
  saveSchedule(id: string | null, input: ScheduleBlockInput): Promise<string>
  removeSchedule(id: string): Promise<void>
  timeOff(range?: InstantRange): Promise<TimeOff[]>
  saveTimeOff(id: string | null, input: TimeOffInput): Promise<string>
  removeTimeOff(id: string): Promise<void>
  /** Recordatorios pendientes con vencimiento anterior a `until`, y los atendidos en el rango. */
  reminders(range: InstantRange): Promise<Reminder[]>
  setReminderStatus(
    id: string,
    status: 'enviado' | 'descartado',
    channel: 'whatsapp' | 'llamada' | 'otro' | null,
  ): Promise<void>
  reminderSettings(): Promise<ReminderSettings>
  updateReminderSettings(input: ReminderSettings): Promise<ReminderSettings>
}

/** Datos que acompañan un guardado transaccional de catálogo. */
export interface SaveExtra {
  /** Identificador del alta, generado por el cliente y reutilizado en los reintentos. */
  draftId?: string
}
export interface VersionedValue {
  amount: number
  /** AAAA-MM-DD; hoy por defecto. */
  validFrom?: string
}
export interface SaveItemExtra extends SaveExtra {
  price?: VersionedValue | null
}
export interface SaveServiceExtra extends SaveExtra {
  price?: VersionedValue | null
  /** Conjunto completo de técnicos habilitados; null o ausente = sin cambios. */
  staffIds?: string[] | null
}
export interface SaveStaffExtra extends SaveExtra {
  compensation?: CompensationInput | null
}

/** Fase 3: inventario, ventas y reportes. Todas las escrituras son transaccionales en el servidor. */
export interface CommerceGateway {
  /** Existencias por almacén (opcionalmente de una sucursal o almacén). */
  stock(filter?: { branchId?: string | null; warehouseId?: string | null }): Promise<StockRow[]>
  /** Registra un documento de inventario completo; devuelve su id. Idempotente por `requestId`. */
  postInventory(input: InventoryDocumentInput): Promise<string>
  /** Movimientos de inventario por fecha de negocio (AAAA-MM-DD, inclusivo). */
  movements(query: {
    from: string
    to: string
    warehouseId?: string | null
    itemId?: string | null
  }): Promise<MovementRow[]>
  kardex(query: { itemId: string; from: string; to: string; warehouseId?: string | null }): Promise<Kardex>
  /** Confirma una venta (venta, pagos, inventario y comisiones en una transacción). Idempotente. */
  confirmSale(input: SaleInput): Promise<string>
  /** Anula una venta con motivo (contramovimientos). Repetirla no duplica la anulación. */
  voidSale(id: string, reason: string): Promise<void>
  sales(query: SalesQuery): Promise<SaleSummary[]>
  sale(id: string): Promise<Sale>
  /** Id de la venta confirmada de la cita, o null si no tiene (índice único por cita). */
  appointmentSaleId(appointmentId: string): Promise<string | null>
  salesReport(query: { from: string; to: string; branchId?: string | null }): Promise<SalesReport>
  rotation(query: { from: string; to: string; branchId?: string | null }): Promise<RotationRow[]>
  commissions(query: { from: string; to: string; staffId?: string | null }): Promise<CommissionEntryRow[]>
}

/** Fases 4 y 5: compras, gastos, caja, adelantos y planilla. Todas las escrituras son RPC idempotentes. */
export interface OperationsGateway {
  suppliers(): Promise<Supplier[]>
  saveSupplier(id: string | null, input: SupplierInput): Promise<string>
  expenses(query: { from: string; to: string }): Promise<Expense[]>
  recordExpense(input: ExpenseInput): Promise<string>
  voidExpense(id: string, reason: string): Promise<void>
  /** Obligaciones pendientes de pago. */
  expenseObligations(): Promise<ExpenseObligation[]>
  createExpenseObligation(input: ExpenseObligationInput): Promise<string>
  payExpenseObligation(input: ObligationPaymentInput): Promise<string>
  voidExpenseObligation(id: string, reason: string): Promise<void>
  purchases(query: { from: string; to: string }): Promise<Purchase[]>
  recordPurchase(input: PurchaseInput): Promise<string>
  payPurchase(input: PurchasePaymentInput): Promise<string>
  voidPurchase(id: string, reason: string): Promise<void>
  purchasesExpensesReport(query: {
    from: string
    to: string
    branchId?: string | null
  }): Promise<PurchasesExpensesReport>
  /** Cajas recientes (la abierta primero). */
  cashSessions(): Promise<CashSession[]>
  cashSummary(sessionId: string): Promise<CashSummary>
  openCash(input: { branchId: string; openingCash: number; notes?: string | null }): Promise<string>
  cashMovement(input: CashMovementInput): Promise<string>
  /** Registra un conteo (arqueo) sin cerrar. Con diferencia: alerta persistente, reconteo y justificación obligatorios. */
  submitCashCount(input: CashCountInput): Promise<CashCountResult>
  /** Cierre normal: solo si el último conteo cuadra y sigue vigente. */
  closeCash(input: { sessionId: string; notes?: string | null }): Promise<void>
  /** Cierre excepcional con diferencia (solo con permiso de autorización); la diferencia real se conserva. */
  authorizeCashException(input: { sessionId: string; note: string; singleAdmin?: boolean }): Promise<void>
  cashDetail(sessionId: string): Promise<CashSessionDetail>
  /** Alertas de caja pendientes (solo administrador). */
  cashAlerts(): Promise<CashAlert[]>
  advances(): Promise<Advance[]>
  recordAdvance(input: AdvanceInput): Promise<string>
  voidAdvance(id: string, reason: string): Promise<void>
  payrollPreview(query: { periodStart: string; periodEnd: string }): Promise<PayrollPreviewRow[]>
  approvePayroll(input: PayrollInput): Promise<string>
  voidPayroll(id: string, reason: string): Promise<void>
  payrollRuns(): Promise<PayrollRun[]>
  payPayroll(input: PayrollPaymentInput): Promise<string>
  attendanceSheet(query: { periodStart: string; periodEnd: string }): Promise<AttendanceSheetRow[]>
  /** `status` null retira la anotación del día. */
  saveAttendance(input: {
    staffId: string
    date: string
    status: AttendanceStatus | null
    note?: string | null
  }): Promise<void>
  managementReport(query: { from: string; to: string }): Promise<ManagementReport>
  /** Ventas que originaron las comisiones liquidadas en un comprobante. */
  payrollLineCommissions(lineId: string): Promise<PayrollLineCommission[]>
  /** Rentabilidad por producto y servicio con el costo real reconocido por inventario. */
  profitabilityReport(query: { from: string; to: string }): Promise<ProfitabilityReport>
  /** Historial de costos de referencia (fabricación o adquisición) de un producto. */
  itemCosts(itemId: string): Promise<ItemCostVersion[]>
  saveItemCost(input: ItemCostInput): Promise<void>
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
  readonly patients: PatientsGateway
  readonly agenda: AgendaGateway
  readonly commerce: CommerceGateway
  readonly operations: OperationsGateway
  readonly users: UsersGateway
  readonly catalog: {
    staff(): Promise<StaffMember[]>
    services(): Promise<ServiceRow[]>
    items(): Promise<ItemRow[]>
    units(): Promise<Unit[]>
    importRuns(): Promise<ImportRun[]>
    /**
     * Alta (id null) o edición; devuelve el id. Con `extra.price` guarda también el precio en la
     * MISMA transacción. `extra.draftId` es el identificador del alta generado por el cliente y
     * conservado entre reintentos: repetir la solicitud no duplica el registro.
     */
    saveItem(id: string | null, input: ItemInput, extra?: SaveItemExtra): Promise<string>
    /**
     * Registra un precio de venta vigente desde `validFrom` (hoy por defecto; nunca en el pasado).
     * Crea una versión nueva; las vigencias en curso o cerradas no se modifican.
     */
    setItemPrice(itemId: string, price: number, validFrom?: string): Promise<void>
    /** Servicio con técnicos habilitados y precio en una sola transacción (ver `saveItem`). */
    saveService(id: string | null, input: ServiceInput, extra?: SaveServiceExtra): Promise<string>
    setServicePrice(serviceId: string, price: number, validFrom?: string): Promise<void>
    serviceCategories(): Promise<ServiceCategory[]>
    /** Reemplaza los técnicos habilitados del servicio. */
    setServiceStaff(serviceId: string, staffIds: string[]): Promise<void>
    /** Historial de vigencias (más reciente primero). */
    versions(target: VersionedTarget, id: string): Promise<EffectiveVersion[]>
    /** Elimina una vigencia futura (las vigentes o cerradas están protegidas por la base de datos). */
    removeVersion(target: VersionedTarget, id: string, validFrom: string): Promise<void>
    /** Empleado y base salarial en una sola transacción (ver `saveItem`). */
    saveStaff(id: string | null, input: StaffInput, extra?: SaveStaffExtra): Promise<string>
    compensation(staffId: string): Promise<Compensation | null>
    setCompensation(staffId: string, input: CompensationInput): Promise<void>
    commissionRules(): Promise<CommissionRule[]>
    saveCommissionRule(id: string | null, input: CommissionRuleInput): Promise<void>
    /** Cierra la regla el día anterior y crea su continuación con el nuevo porcentaje. */
    newCommissionVersion(id: string, validFrom: string, rate: number, notes: string | null): Promise<string>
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
