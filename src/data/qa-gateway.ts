/**
 * Fuente de datos FICTICIA para QA y demostraciones locales.
 * Solo se incluye en el bundle cuando se compila con `--mode qa`.
 * Escenarios por parámetro de URL al cargar: ?qa=vacio | ?qa=error | ?qa=multi.
 * «demo» reproduce la clínica real (una sede y un almacén central); «multi» agrega una segunda
 * sede y dos almacenes especializados para probar la arquitectura de expansión.
 */
import { addDays, clinicDateKey } from '@/lib/format'
import { pickCurrentPrice as pickRow } from './current-price'
import { createQaPatientsAndAgenda, emptyAgenda, seedDemoAgenda, type QaAgendaState } from './qa-agenda'
import { createQaCommerce, emptyCommerce, type QaCommerceState } from './qa-commerce'
import { createQaOperations, emptyOperations, type QaOperationsState } from './qa-operations'
import type { Access, AppUser, AssignUserInput, Permission } from '@/types/access'
import { FIXED_PERMISSIONS, PERMISSION_REQUIRES, permissionChanges, ROLE_PERMISSIONS } from '@/types/access'
import type {
  Branch,
  BranchInput,
  ClinicSettings,
  CommissionRule,
  EffectiveVersion,
  ServiceCategory,
  ImportRun,
  ItemRow,
  PaymentMethod,
  PayMode,
  PaymentMethodInput,
  ReviewFlag,
  ServiceRow,
  SessionUser,
  StaffMember,
  Unit,
  Warehouse,
  WarehouseInput,
} from '@/types/domain'
import { AppError } from './errors'
import type { CrudRepository, DataGateway } from './gateway'

export const QA_CREDENTIALS = { email: 'admin@qa.podolife.test', password: 'qa-podolife' } as const
export const QA_NO_ACCESS_EMAIL = 'sinacceso@qa.podolife.test'
export const QA_RECEPCION_EMAIL = 'recepcion@qa.podolife.test'
export const QA_TECNICO_EMAIL = 'tecnico@qa.podolife.test'
/** Cuenta de autenticación ya creada pero sin perfil asignado (para probar la asignación). */
export const QA_PENDING_EMAIL = 'nuevo@qa.podolife.test'

type Scenario = 'demo' | 'multi' | 'vacio' | 'error'

interface QaState {
  scenario: Scenario
  settings: ClinicSettings
  branches: Branch[]
  warehouses: Warehouse[]
  paymentMethods: PaymentMethod[]
  staff: StaffMember[]
  services: ServiceRow[]
  items: ItemRow[]
  commissionRules: CommissionRule[]
  reviewFlags: ReviewFlag[]
  importRuns: ImportRun[]
  categories: ServiceCategory[]
  /** Historiales con vigencia (id del artículo, servicio o empleado → versiones). */
  itemPrices: Record<string, EffectiveVersion[]>
  servicePrices: Record<string, EffectiveVersion[]>
  salaries: Record<string, (EffectiveVersion & { salaryDayDivisor: number; payMode?: PayMode })[]>
  agenda: QaAgendaState
  commerce: QaCommerceState
  ops?: QaOperationsState
  /** Usuarios con perfil asignado (además del administrador original). */
  users?: AppUser[]
  /** Cuentas ficticias creadas desde la aplicación (solo demostración). */
  accounts?: { id: string; email: string; password: string }[]
  /** La existencia inicial de demostración ya se registró. */
  commerceSeeded?: boolean
}

const QA_UNITS: Unit[] = [
  { code: 'caja', name: 'Caja' },
  { code: 'frasco', name: 'Frasco' },
  { code: 'unidad', name: 'Unidad' },
]

const STATE_KEY = 'podolife-qa-state-v5'
const SESSION_KEY = 'podolife-qa-session'

function seed(scenario: Scenario): QaState {
  const settings: ClinicSettings = {
    tradeName: 'Clínica Demo QA',
    legalName: null,
    taxId: null,
    phone: null,
    email: null,
    address: null,
    receiptFooter: null,
    currencyCode: 'NIO',
    timeZone: 'America/Managua',
    updatedAt: new Date().toISOString(),
  }
  if (scenario !== 'demo' && scenario !== 'multi') {
    return {
      scenario,
      settings,
      branches: [],
      warehouses: [],
      paymentMethods: [],
      staff: [],
      services: [],
      items: [],
      commissionRules: [],
      reviewFlags: [],
      importRuns: [],
      categories: [],
      itemPrices: {},
      servicePrices: {},
      salaries: {},
      agenda: emptyAgenda(),
      commerce: emptyCommerce(),
    }
  }
  const v = (validFrom: string, value: string | null): EffectiveVersion => ({ validFrom, value, notes: null })
  return {
    scenario,
    settings: { ...settings, phone: '0000-0000', address: 'Dirección ficticia de prueba' },
    branches: [
      { id: 'qa-b1', code: 'QA-CENTRAL', name: 'Sucursal Demo QA', address: null, phone: null, isActive: true },
      ...(scenario === 'multi'
        ? [{ id: 'qa-b2', code: 'QA-NORTE', name: 'Sucursal Norte QA', address: null, phone: null, isActive: true }]
        : []),
    ],
    warehouses:
      scenario === 'multi'
        ? [
            {
              id: 'qa-w1',
              branchId: 'qa-b1',
              code: 'QA-VITRINA',
              name: 'Vitrina demo',
              purpose: 'venta',
              isActive: true,
            },
            {
              id: 'qa-w2',
              branchId: 'qa-b1',
              code: 'QA-CLINICO',
              name: 'Bodega clínica demo',
              purpose: 'clinico',
              isActive: true,
            },
          ]
        : [
            {
              id: 'qa-w1',
              branchId: 'qa-b1',
              code: 'QA-ALMACEN',
              name: 'Almacén central',
              purpose: 'general',
              isActive: true,
            },
          ],
    paymentMethods: [
      {
        id: 'qa-p1',
        code: 'QA-EFECTIVO',
        name: 'Efectivo (demo)',
        kind: 'efectivo',
        requiresReference: false,
        sortOrder: 1,
        isActive: true,
      },
      {
        id: 'qa-p2',
        code: 'QA-TARJETA',
        name: 'Tarjeta (demo)',
        kind: 'tarjeta',
        requiresReference: true,
        sortOrder: 2,
        isActive: true,
      },
    ],
    staff: [
      {
        id: 'qa-s1',
        fullName: 'Técnico Demo A',
        roleTitle: 'Podólogo(a)',
        isTechnician: true,
        isActive: true,
        phone: '8888-1001',
        hireDate: '2024-01-15',
        hasBaseSalary: true,
        fromInitialLoad: true,
        sourceKey: 'staff:qa-tecnico-a',
      },
      {
        id: 'qa-s2',
        fullName: 'Técnico Demo B',
        roleTitle: 'Podólogo(a)',
        isTechnician: true,
        isActive: true,
        phone: null,
        hireDate: null,
        hasBaseSalary: false,
        fromInitialLoad: true,
        sourceKey: 'staff:qa-tecnico-b',
      },
      {
        id: 'qa-s3',
        fullName: 'Recepción Demo',
        roleTitle: 'Recepción',
        isTechnician: false,
        isActive: true,
        phone: null,
        hireDate: null,
        hasBaseSalary: true,
        fromInitialLoad: false,
        sourceKey: null,
      },
    ],
    services: [
      {
        id: 'qa-sv1',
        name: 'Servicio demo con tarifa',
        categoryId: 'qa-cat1',
        categoryName: 'Categoría demo',
        description: 'Descripción ficticia del servicio.',
        staffIds: ['qa-s1', 'qa-s2'],
        durationMinutes: 45,
        currentPrice: '100.00',
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'srv:qa-con-tarifa',
      },
      {
        id: 'qa-sv2',
        name: 'Servicio demo sin tarifa',
        categoryId: 'qa-cat1',
        categoryName: 'Categoría demo',
        description: null,
        staffIds: ['qa-s1'],
        durationMinutes: null,
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'srv:qa-sin-tarifa',
      },
      {
        id: 'qa-sv3',
        name: 'Servicio demo inactivo',
        categoryId: null,
        categoryName: null,
        description: null,
        staffIds: [],
        durationMinutes: 30,
        currentPrice: '50.00',
        isActive: false,
        fromInitialLoad: false,
        sourceKey: null,
      },
    ],
    items: [
      {
        id: 'qa-i1',
        sku: 'QA-PROD-1',
        name: 'Producto demo',
        kind: 'producto',
        unitCode: 'unidad',
        unitName: 'Unidad',
        minStock: '2',
        currentPrice: '75.00',
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'item:qa-producto',
      },
      {
        id: 'qa-i2',
        sku: null,
        name: 'Producto demo sin precio',
        kind: 'producto',
        unitCode: 'frasco',
        unitName: 'Frasco',
        minStock: null,
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'item:qa-producto-sin-precio',
      },
      {
        id: 'qa-i3',
        sku: 'QA-SUM-1',
        name: 'Suministro demo',
        kind: 'suministro',
        unitCode: 'caja',
        unitName: 'Caja',
        minStock: '1',
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'item:qa-suministro',
      },
    ],
    commissionRules: [
      {
        id: 'qa-r1',
        name: 'Comisión demo por productos',
        appliesTo: 'producto',
        rate: '0.1',
        serviceId: null,
        serviceName: null,
        itemId: null,
        itemName: null,
        staffId: null,
        staffName: null,
        validFrom: '2026-06-15',
        validTo: null,
        notes: 'Regla ficticia de QA.',
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'rule:producto',
      },
      {
        id: 'qa-r2',
        name: 'Comisión demo de equipo',
        appliesTo: 'equipo',
        rate: '0.04',
        serviceId: null,
        serviceName: null,
        itemId: null,
        itemName: null,
        staffId: null,
        staffName: null,
        validFrom: '2026-06-15',
        validTo: null,
        notes: 'Propuesta ficticia de QA. Inactiva hasta confirmar la base de cálculo.',
        isActive: false,
        fromInitialLoad: true,
        sourceKey: 'rule:equipo',
      },
    ],
    reviewFlags: [
      qaFlag(
        'qa-f1',
        'item',
        'item:qa-producto-sin-precio',
        'sale_price',
        'conflicto',
        'Precios contradictorios en la fuente (50 / 90). Precio pendiente de confirmar.',
        [50, 90],
      ),
      qaFlag(
        'qa-f2',
        'service',
        'srv:qa-sin-tarifa',
        'price',
        'observado',
        'Tarifa pendiente. Importes observados en la fuente: 400 / 500 (3 registro(s)); no se asumen como tarifa.',
        [400, 500],
      ),
      qaFlag(
        'qa-f3',
        'service',
        'srv:qa-sin-tarifa',
        'duration_minutes',
        'ausente',
        'Duración pendiente: la fuente no la registra. Se exigirá al habilitar la agenda.',
        [],
      ),
      qaFlag(
        'qa-f4',
        'staff',
        'staff:qa-tecnico-b',
        'monthly_base_salary',
        'ausente',
        'Sin monto de salario mensual en la fuente. Base salarial pendiente.',
        [],
      ),
      qaFlag(
        'qa-f5',
        'commission',
        'rule:servicio',
        'rate',
        'variable',
        'Comisión por servicios: porcentajes distintos en la fuente (40 % / 50 %). No se cargó una regla única; definir en Configuración.',
        [0.4, 0.5],
      ),
      qaFlag(
        'qa-f6',
        'general',
        null,
        'salary_day_divisor',
        'ausente',
        'No se encontró el divisor diario en fórmulas de la planilla. Se aplicó 30; confirmar.',
        [],
      ),
      qaFlag(
        'qa-f7',
        'commission',
        'rule:equipo',
        'activation',
        'observado',
        'Comisión de equipo: 4 % sobre agregados en la fuente. Se cargó como propuesta inactiva: confirmar sobre qué base se calcula y activarla en Configuración.',
        [0.04],
      ),
    ],
    importRuns: [],
    categories: [
      { id: 'qa-cat1', name: 'Categoría demo' },
      { id: 'qa-cat2', name: 'Otra categoría demo' },
    ],
    itemPrices: { 'qa-i1': [v('2026-06-15', '75.00')] },
    servicePrices: { 'qa-sv1': [v('2026-06-15', '100.00')], 'qa-sv3': [v('2026-06-15', '50.00')] },
    salaries: {
      'qa-s1': [{ ...v('2026-06-15', '1000.00'), salaryDayDivisor: 30 }],
      'qa-s2': [{ ...v('2026-06-15', null), salaryDayDivisor: 30 }],
      'qa-s3': [{ ...v('2026-06-15', '900.00'), salaryDayDivisor: 30 }],
    },
    agenda: seedDemoAgenda(clinicDateKey(), scenario === 'multi'),
    commerce: emptyCommerce(),
  }
}

function qaFlag(
  id: string,
  entity: ReviewFlag['entity'],
  entityKey: string | null,
  field: string,
  reason: ReviewFlag['reason'],
  message: string,
  observed: number[],
): ReviewFlag {
  return { id, entity, entityKey, field, reason, message, observed, resolvedAt: null, resolution: null }
}

function readScenarioFromUrl(): Scenario | null {
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(window.location.search).get('qa')
  return value === 'vacio' || value === 'error' || value === 'demo' || value === 'multi' ? value : null
}

function loadState(): QaState {
  const requested = readScenarioFromUrl()
  if (!requested) {
    try {
      const saved = sessionStorage.getItem(STATE_KEY)
      if (saved) return JSON.parse(saved) as QaState
    } catch {
      /* estado corrupto: se reinicia */
    }
  }
  const state = seed(requested ?? 'demo')
  persist(state)
  return state
}

function persist(state: QaState) {
  try {
    sessionStorage.setItem(STATE_KEY, JSON.stringify(state))
  } catch {
    /* almacenamiento no disponible: el estado vive solo en memoria */
  }
}

/** Valor vigente de un historial con vigencias. */
function pickCurrentPrice(versions: readonly EffectiveVersion[], today: string): string | null {
  return pickRow(
    versions.map((x) => ({ valid_from: x.validFrom, value: x.value })),
    (x) => x.value,
    today,
  )
}
const formatKey = (key: string) => key.split('-').reverse().join('/')
const delay = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms))
const newId = () => `qa-${Math.random().toString(36).slice(2, 10)}`

/** Réplica de `_commission_scope`: destino, servicio y empleado. */
function commissionScope(r: Pick<CommissionRule, 'appliesTo' | 'serviceId' | 'staffId'> & { itemId?: string | null }) {
  return [r.appliesTo, r.serviceId ?? '*', r.itemId ?? '*', r.staffId ?? '*'].join('|')
}

/** Superposición de períodos de fechas cerrados (`daterange '[]'`); `null` = sin fin. */
function periodsOverlap(aFrom: string, aTo: string | null, bFrom: string, bTo: string | null) {
  return (aTo === null || bFrom <= aTo) && (bTo === null || aFrom <= bTo)
}

/**
 * `assumeAdmin`: solo para pruebas automáticas que llaman a la pasarela sin iniciar sesión; sin
 * sesión actúa con los permisos del administrador. La aplicación nunca lo usa.
 */
export function createQaGateway(options: { assumeAdmin?: boolean } = {}): DataGateway {
  const state = loadState()
  const listeners = new Set<(u: SessionUser | null) => void>()
  /** Réplica de una transacción de PostgreSQL: si algo falla, el estado vuelve atrás por completo. */
  const transaction = async <T>(fn: () => Promise<T>): Promise<T> => {
    const snapshot = structuredClone(state)
    try {
      const result = await fn()
      persist(state)
      return result
    } catch (error) {
      Object.assign(state, snapshot)
      persist(state)
      throw error
    }
  }
  /** Id del alta: el del cliente (reintentos) o uno nuevo. Un reintento de alta ya creada actualiza. */
  const targetId = (id: string | null, draftId: string | undefined, exists: (x: string) => boolean) => {
    if (id) {
      if (!exists(id)) throw new AppError('not_found', 'No se encontró el registro solicitado.')
      return { id, create: false }
    }
    const draft = draftId ?? newId()
    return { id: draft, create: !exists(draft) }
  }

  const readSession = (): SessionUser | null => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY)
      return raw ? (JSON.parse(raw) as SessionUser) : null
    } catch {
      return null
    }
  }
  const writeSession = (user: SessionUser | null) => {
    try {
      if (user) sessionStorage.setItem(SESSION_KEY, JSON.stringify(user))
      else sessionStorage.removeItem(SESSION_KEY)
    } catch {
      /* sin almacenamiento */
    }
    listeners.forEach((l) => l(user))
  }

  async function guard() {
    await delay()
    if (state.scenario === 'error') {
      throw new AppError(
        'network',
        'No hay conexión con el servidor. Verifique su red e intente de nuevo.',
        'QA: error simulado',
      )
    }
  }

  function repo<T extends { id: string; code: string }, I extends { code: string }>(
    key: 'branches' | 'warehouses' | 'paymentMethods',
    sort: (a: T, b: T) => number,
    canDelete: (id: string) => boolean = () => true,
  ): CrudRepository<T, I> {
    const rows = () => state[key] as unknown as T[]
    const setRows = (next: T[]) => {
      ;(state as unknown as Record<string, T[]>)[key] = next
      persist(state)
    }
    return {
      async list() {
        await guard()
        return [...rows()].sort(sort)
      },
      async create(input) {
        await guard()
        if (rows().some((r) => r.code === input.code)) {
          throw new AppError('duplicate', 'Ya existe un registro con ese código o nombre.')
        }
        const row = { ...input, id: newId() } as unknown as T
        setRows([...rows(), row])
        return row
      },
      async update(id, input) {
        await guard()
        const current = rows().find((r) => r.id === id)
        if (!current) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        if (input.code && rows().some((r) => r.code === input.code && r.id !== id)) {
          throw new AppError('duplicate', 'Ya existe un registro con ese código o nombre.')
        }
        const updated = { ...current, ...input } as T
        setRows(rows().map((r) => (r.id === id ? updated : r)))
        return updated
      },
      async remove(id) {
        await guard()
        if (!canDelete(id)) {
          throw new AppError(
            'in_use',
            'No se puede completar: el registro está relacionado con otros datos. Puede desactivarlo en su lugar.',
          )
        }
        setRows(rows().filter((r) => r.id !== id))
      },
    }
  }

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es')

  /** Igual que los disparadores de la base: guardar un valor resuelve su campo pendiente. */
  function resolveFlags(entityKey: string | null, fields: string[]) {
    if (!entityKey) return persist(state)
    const now = new Date().toISOString()
    state.reviewFlags = state.reviewFlags.map((f) =>
      !f.resolvedAt && f.entityKey === entityKey && fields.includes(f.field)
        ? { ...f, resolvedAt: now, resolution: 'valor' as const }
        : f,
    )
    persist(state)
  }

  /** Perfil del usuario en sesión (réplica de my_access): el administrador original o un usuario activo. */
  function qaAccess(): Access | null {
    const user = readSession() ?? (options.assumeAdmin ? { id: 'qa-admin', email: QA_CREDENTIALS.email } : null)
    if (!user) return null
    if (user.id === 'qa-admin') {
      return {
        userId: user.id,
        role: 'administrador',
        displayName: 'Administrador',
        permissions: ROLE_PERMISSIONS.administrador,
      }
    }
    const profile = (state.users ?? []).find((u) => u.userId === user.id && u.isActive)
    if (!profile) return null
    return {
      userId: user.id,
      role: profile.role,
      displayName: profile.displayName,
      permissions: profile.permissions,
      staffId: profile.staffId,
      customized: profile.customized,
    }
  }
  const can = (permission: Permission) => qaAccess()?.permissions.includes(permission) ?? false
  const actor = () => ({ id: readSession()?.id ?? '', name: qaAccess()?.displayName ?? 'Usuario' })
  /** El técnico queda limitado a su ficha ('' = sin ficha: no ve nada). */
  const scope = () => {
    const current = qaAccess()
    return current && !current.permissions.includes('records.all') ? (current.staffId ?? '') : undefined
  }
  const admins = () => [
    'qa-admin',
    ...(state.users ?? []).filter((u) => u.isActive && u.permissions.includes('cash.authorize')).map((u) => u.userId),
  ]
  const DEMO_ACCOUNTS: Record<string, string> = {
    [QA_CREDENTIALS.email]: 'qa-admin',
    [QA_NO_ACCESS_EMAIL]: 'qa-noadmin',
    [QA_RECEPCION_EMAIL]: 'qa-recepcion',
    [QA_TECNICO_EMAIL]: 'qa-tecnico',
    [QA_PENDING_EMAIL]: 'qa-nuevo',
  }
  /** Cuentas ficticias: las de demostración y las creadas desde la pantalla de usuarios. */
  function qaAccount(email: string): { id: string; password: string; created: boolean } | null {
    if (DEMO_ACCOUNTS[email]) return { id: DEMO_ACCOUNTS[email], password: QA_CREDENTIALS.password, created: false }
    const own = (state.accounts ?? []).find((a) => a.email === email)
    return own ? { id: own.id, password: own.password, created: true } : null
  }
  function assignProfile(input: AssignUserInput) {
    const email = input.email.trim().toLowerCase()
    const name = input.displayName.trim()
    if (!name) throw new AppError('invalid', 'Escriba el nombre del usuario.')
    let staffId: string | null = null
    if (input.role === 'tecnico') {
      const staff = state.staff.find((m) => m.id === input.staffId && m.isTechnician && m.isActive)
      if (!staff) throw new AppError('invalid', 'Vincule el usuario técnico con su ficha de personal (técnico activo).')
      staffId = staff.id
    }
    const account = qaAccount(email)
    if (!account) throw new AppError('invalid', 'No existe una cuenta con ese correo.')
    if (account.id === 'qa-admin')
      throw new AppError('invalid', 'La cuenta administradora no se modifica desde la aplicación.')
    if (account.id === readSession()?.id)
      throw new AppError('invalid', 'No puede cambiar su propio perfil: pídalo a otro administrador.')
    const users = (state.users ??= [])
    // Con el mismo perfil se conservan los ajustes; un perfil nuevo empieza de su plantilla.
    const previous = users.find((u) => u.userId === account.id && u.role === input.role)
    const row: AppUser = {
      userId: account.id,
      email,
      role: input.role,
      displayName: name,
      isActive: true,
      staffId,
      protected: false,
      permissions: previous?.permissions ?? ROLE_PERMISSIONS[input.role],
      customized: previous?.customized ?? false,
      permissionsChangedAt: previous?.permissionsChangedAt ?? null,
      permissionsChangedBy: previous?.permissionsChangedBy ?? null,
    }
    const i = users.findIndex((u) => u.userId === account.id)
    if (i >= 0) users[i] = row
    else users.push(row)
  }
  const needUsers = () => {
    if (!can('users.manage')) throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
  }

  const qaAgenda = createQaPatientsAndAgenda(
    () => ({
      staff: state.staff,
      services: state.services,
      branches: state.branches,
      agenda: state.agenda,
      chargedAppointmentIds: () =>
        new Set(
          state.commerce.sales
            .filter((s) => s.status === 'confirmada' && s.appointmentId)
            .map((s) => s.appointmentId as string),
        ),
    }),
    {
      guard,
      persist: () => persist(state),
      today: () => clinicDateKey(),
      clinicName: () => state.settings.tradeName,
      actor,
      can,
      scope,
    },
  )

  const qaCommerce = createQaCommerce(
    () => ({
      items: state.items,
      services: state.services,
      staff: state.staff,
      branches: state.branches,
      warehouses: state.warehouses,
      paymentMethods: state.paymentMethods,
      commissionRules: state.commissionRules,
      patients: state.agenda.patients,
      appointments: state.agenda.appointments,
      itemPrice: (id) => pickCurrentPrice(state.itemPrices[id] ?? [], clinicDateKey()),
      servicePrice: (id) => pickCurrentPrice(state.servicePrices[id] ?? [], clinicDateKey()),
      payMode: (staffId, on) =>
        [...(state.salaries[staffId] ?? [])]
          .filter((x) => x.validFrom <= on)
          .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]?.payMode ?? null,
      commerce: state.commerce,
      hasOpenCash: (branchId) =>
        (state.ops?.sessions ?? []).some((x) => x.branchId === branchId && x.status === 'abierta'),
    }),
    {
      guard,
      persist: () => persist(state),
      today: () => clinicDateKey(),
      newId,
      guardFunds: <T>(fn: () => T): T => qaOperations.guardFunds(fn),
    },
  )
  state.ops ??= emptyOperations()
  state.users ??= [
    {
      userId: 'qa-recepcion',
      email: QA_RECEPCION_EMAIL,
      role: 'recepcion',
      displayName: 'Recepción QA',
      isActive: true,
      staffId: null,
      protected: false,
      permissions: ROLE_PERMISSIONS.recepcion,
      customized: false,
    },
    {
      userId: 'qa-tecnico',
      email: QA_TECNICO_EMAIL,
      role: 'tecnico',
      displayName: 'Técnico QA',
      isActive: true,
      staffId: 'qa-s1',
      protected: false,
      permissions: ROLE_PERMISSIONS.tecnico,
      customized: false,
    },
  ]
  const qaOperations = createQaOperations(
    () => ({
      items: state.items,
      staff: state.staff,
      branches: state.branches,
      warehouses: state.warehouses,
      paymentMethods: state.paymentMethods,
      salary: (staffId, on) => {
        const v = [...(state.salaries[staffId] ?? [])]
          .filter((x) => x.validFrom <= on)
          .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]
        return v
          ? {
              monthly: v.value === null ? null : Number(v.value),
              divisor: v.salaryDayDivisor,
              payMode: v.payMode ?? 'salario_comision',
            }
          : null
      },
      ops: state.ops!,
      commerce: qaCommerce.internals,
      services: () => state.services,
      itemPrice: (id, on) => pickCurrentPrice(state.itemPrices[id] ?? [], on),
      schedules: () => state.agenda.schedules,
      appointments: () => state.agenda.appointments,
      snapshotCommerce: () => {
        const copy = structuredClone(state.commerce)
        return () => Object.assign(state.commerce, copy)
      },
    }),
    { guard, persist: () => persist(state), today: () => clinicDateKey(), newId, actor, can, admins },
  )
  // Existencia inicial ficticia de la demostración, registrada como un conteo físico real.
  if ((state.scenario === 'demo' || state.scenario === 'multi') && !state.commerceSeeded) {
    qaCommerce.seed({
      requestId: 'qa-apertura-vitrina',
      kind: 'apertura',
      warehouseId: 'qa-w1',
      lines: [{ itemId: 'qa-i1', quantity: 12, unitCost: 40 }],
    })
    qaCommerce.seed({
      requestId: 'qa-apertura-clinico',
      kind: 'apertura',
      warehouseId: state.scenario === 'multi' ? 'qa-w2' : 'qa-w1',
      lines: [{ itemId: 'qa-i3', quantity: 6 }],
    })
    state.commerceSeeded = true
    persist(state)
  }

  /** Réplica de guard_effective_history: solo se crean o cambian vigencias desde hoy. */
  function assertEditableVersion(validFrom: string, creating = false) {
    if (validFrom < clinicDateKey()) {
      throw new AppError(
        'invalid',
        creating
          ? 'Las vigencias se registran desde hoy o una fecha futura.'
          : `La vigencia desde el ${formatKey(validFrom)} ya está en curso o cerrada y forma parte del historial. Registre una nueva vigencia.`,
      )
    }
  }

  function upsertVersion(list: Record<string, EffectiveVersion[]>, id: string, validFrom: string, value: string) {
    assertEditableVersion(validFrom, true)
    const versions = (list[id] ??= [])
    const existing = versions.find((x) => x.validFrom === validFrom)
    if (existing) existing.value = value
    else versions.push({ validFrom, value, notes: null })
    persist(state)
  }

  return {
    kind: 'qa',
    auth: {
      async getSession() {
        return readSession()
      },
      onChange(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      async signIn(email, password) {
        await delay(250)
        const normalized = email.trim().toLowerCase()
        const account = qaAccount(normalized)
        const banned = (state.users ?? []).some((u) => u.userId === account?.id && !u.isActive && account?.created)
        if (!account || password !== account.password || banned) {
          throw new AppError('auth', 'Correo o contraseña incorrectos.')
        }
        const user = { id: account.id, email: normalized }
        writeSession(user)
        return user
      },
      async signOut() {
        await delay(60)
        writeSession(null)
      },
      async isAdmin() {
        await delay(60)
        return readSession()?.id === 'qa-admin'
      },
      async access() {
        await delay(60)
        return qaAccess()
      },
      async requestPasswordReset(email) {
        await delay(200)
        // Igual que Supabase: no revela si el correo existe.
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
          throw new AppError('invalid', 'Indique un correo válido.')
        }
      },
      async updatePassword(newPassword) {
        await delay(200)
        if (!readSession()) throw new AppError('auth', 'No fue posible validar la sesión. Ingrese nuevamente.')
        if (newPassword.length < 10) throw new AppError('invalid', 'La contraseña no cumple los requisitos mínimos.')
        if (newPassword === QA_CREDENTIALS.password) {
          throw new AppError('invalid', 'La nueva contraseña debe ser distinta de la anterior.')
        }
      },
      async signOutOthers() {
        await delay(120)
      },
      onPasswordRecovery(listener) {
        // QA: ?qa-recuperacion=1 simula la apertura de un enlace de recuperación.
        if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('qa-recuperacion')) {
          writeSession({ id: 'qa-admin', email: QA_CREDENTIALS.email })
          setTimeout(listener, 0)
        }
        return () => {}
      },
    },
    settings: {
      async get() {
        await guard()
        return { ...state.settings }
      },
      async update(input) {
        await guard()
        state.settings = { ...state.settings, ...input, updatedAt: new Date().toISOString() }
        persist(state)
        return { ...state.settings }
      },
    },
    branches: repo<Branch, BranchInput>('branches', byName, (id) => !state.warehouses.some((w) => w.branchId === id)),
    warehouses: repo<Warehouse, WarehouseInput>('warehouses', byName),
    paymentMethods: repo<PaymentMethod, PaymentMethodInput>(
      'paymentMethods',
      (a, b) => a.sortOrder - b.sortOrder || byName(a, b),
    ),
    patients: qaAgenda.patients,
    agenda: qaAgenda.agenda,
    commerce: qaCommerce,
    operations: qaOperations,
    users: {
      async list() {
        await guard()
        if (!can('users.manage')) throw new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.')
        return [
          {
            userId: 'qa-admin',
            email: QA_CREDENTIALS.email,
            role: 'administrador',
            displayName: 'Administrador',
            isActive: true,
            staffId: null,
            protected: true,
            permissions: ROLE_PERMISSIONS.administrador,
            customized: false,
          },
          ...(state.users ?? []),
        ]
      },
      async create(input) {
        await guard()
        needUsers()
        const email = input.email.trim().toLowerCase()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('invalid', 'Indique un correo válido.')
        if (input.password.length < 10 || !/[a-z]/i.test(input.password) || !/\d/.test(input.password)) {
          throw new AppError(
            'invalid',
            'La contraseña temporal debe tener al menos 10 caracteres, con letras y números.',
          )
        }
        if (qaAccount(email)) {
          throw new AppError(
            'duplicate',
            'Ya existe una cuenta con ese correo. Use «Cuenta existente» para darle un perfil.',
          )
        }
        const accounts = (state.accounts ??= [])
        accounts.push({ id: `qa-cuenta-${accounts.length + 1}`, email, password: input.password })
        try {
          assignProfile({ ...input, email })
        } catch (error) {
          accounts.pop()
          throw error
        }
        persist(state)
      },
      async assign(input) {
        await guard()
        needUsers()
        assignProfile(input)
        persist(state)
      },
      async setActive(userId, active) {
        await guard()
        needUsers()
        if (userId === 'qa-admin')
          throw new AppError('invalid', 'La cuenta administradora no se modifica desde la aplicación.')
        if (userId === readSession()?.id) throw new AppError('invalid', 'No puede desactivar su propia cuenta.')
        const u = (state.users ?? []).find((x) => x.userId === userId)
        if (!u) throw new AppError('not_found', 'No se encontró el usuario.')
        u.isActive = active
        persist(state)
        return { loginUpdated: true }
      },
      async setPermissions(userId, permissions) {
        await guard()
        needUsers()
        if (userId === 'qa-admin')
          throw new AppError('invalid', 'La cuenta administradora no se modifica desde la aplicación.')
        if (userId === readSession()?.id) throw new AppError('invalid', 'No puede cambiar sus propios permisos.')
        const u = (state.users ?? []).find((x) => x.userId === userId)
        if (!u) throw new AppError('not_found', 'No se encontró el usuario.')
        if (u.role === 'administrador')
          throw new AppError('invalid', 'El perfil Administrador siempre tiene acceso completo.')
        const template = ROLE_PERMISSIONS[u.role]
        const next = [...new Set(permissions ?? template)]
        if (FIXED_PERMISSIONS.some((p) => next.includes(p) !== template.includes(p)))
          throw new AppError('invalid', 'Ese permiso depende del perfil y no se ajusta por usuario.')
        if (!next.includes('records.all') && !u.staffId)
          throw new AppError(
            'invalid',
            'Este usuario no está vinculado a una ficha de personal: necesita ver todas las citas y pacientes.',
          )
        if (next.some((p) => PERMISSION_REQUIRES[p]?.some((d) => !next.includes(d))))
          throw new AppError('invalid', 'La combinación está incompleta: falta un permiso del que depende otro.')
        const { added, removed } = permissionChanges(u.role, next)
        u.permissions = next
        u.customized = added.length + removed.length > 0
        u.permissionsChangedAt = new Date().toISOString()
        u.permissionsChangedBy = actor().name
        persist(state)
      },
    },
    catalog: {
      async staff() {
        await guard()
        const today = clinicDateKey()
        const own = scope()
        return state.staff
          .filter((m) => own === undefined || m.id === own)
          .map((m) => ({
            ...m,
            hasBaseSalary: pickCurrentPrice(state.salaries[m.id] ?? [], today) !== null,
          }))
      },
      async services() {
        await guard()
        const today = clinicDateKey()
        return state.services.map((sv) => ({
          ...sv,
          staffIds: [...sv.staffIds],
          categoryName: state.categories.find((c) => c.id === sv.categoryId)?.name ?? null,
          currentPrice: pickCurrentPrice(state.servicePrices[sv.id] ?? [], today),
        }))
      },
      async items() {
        await guard()
        const today = clinicDateKey()
        return state.items.map((i) => ({
          ...i,
          currentPrice: pickCurrentPrice(state.itemPrices[i.id] ?? [], today),
        }))
      },
      async units() {
        await guard()
        return [...QA_UNITS]
      },
      async importRuns() {
        await guard()
        return [...state.importRuns]
      },
      async saveItem(requestedId, input, extra) {
        await guard()
        const t = targetId(requestedId, extra?.draftId, (x) => state.items.some((i) => i.id === x))
        const id = t.id
        if (input.sku && state.items.some((i) => i.sku === input.sku && i.id !== id)) {
          throw new AppError('duplicate', 'Ya existe un registro con ese código o nombre.')
        }
        const unitName = QA_UNITS.find((u) => u.code === input.unitCode)?.name ?? input.unitCode
        const fields = {
          name: input.name,
          sku: input.sku,
          kind: input.kind,
          unitCode: input.unitCode,
          unitName,
          minStock: input.minStock === null ? null : String(input.minStock),
          isActive: input.isActive,
        }
        return transaction(async () => {
          if (!t.create) {
            state.items = state.items.map((i) => (i.id === id ? { ...i, ...fields } : i))
          } else {
            state.items.push({ id, ...fields, currentPrice: null, fromInitialLoad: false, sourceKey: null })
          }
          if (extra?.price) await this.setItemPrice(id, extra.price.amount, extra.price.validFrom)
          return id
        })
      },
      async setItemPrice(itemId, price, validFrom) {
        await guard()
        const item = state.items.find((i) => i.id === itemId)
        if (!item) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        if (item.kind !== 'producto') {
          throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
        }
        upsertVersion(state.itemPrices, itemId, validFrom ?? clinicDateKey(), price.toFixed(2))
        resolveFlags(item.sourceKey, ['sale_price'])
      },
      async saveService(requestedId, input, extra) {
        await guard()
        const t = targetId(requestedId, extra?.draftId, (x) => state.services.some((sv) => sv.id === x))
        const id = t.id
        const fields = {
          name: input.name,
          durationMinutes: input.durationMinutes,
          isActive: input.isActive,
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        }
        return transaction(async () => {
          if (!t.create) {
            state.services = state.services.map((sv) => (sv.id === id ? { ...sv, ...fields } : sv))
            const service = state.services.find((sv) => sv.id === id)
            if (input.durationMinutes !== null) resolveFlags(service?.sourceKey ?? null, ['duration_minutes'])
          } else {
            state.services.push({
              id,
              categoryId: null,
              description: null,
              ...fields,
              staffIds: [],
              categoryName: null,
              currentPrice: null,
              fromInitialLoad: false,
              sourceKey: null,
            })
          }
          if (extra?.staffIds) await this.setServiceStaff(id, extra.staffIds)
          if (extra?.price) await this.setServicePrice(id, extra.price.amount, extra.price.validFrom)
          return id
        })
      },
      async setServicePrice(serviceId, price, validFrom) {
        await guard()
        const service = state.services.find((sv) => sv.id === serviceId)
        if (!service) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        upsertVersion(state.servicePrices, serviceId, validFrom ?? clinicDateKey(), price.toFixed(2))
        resolveFlags(service.sourceKey, ['price'])
      },
      async serviceCategories() {
        await guard()
        return [...state.categories]
      },
      async setServiceStaff(serviceId, staffIds) {
        await guard()
        const service = state.services.find((sv) => sv.id === serviceId)
        if (!service) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        service.staffIds = [...new Set(staffIds)]
        persist(state)
      },
      async versions(target, id) {
        await guard()
        const list = target === 'item' ? state.itemPrices : target === 'service' ? state.servicePrices : state.salaries
        return [...(list[id] ?? [])]
          .sort((a, b) => b.validFrom.localeCompare(a.validFrom))
          .map((x) => ({ validFrom: x.validFrom, value: x.value, notes: x.notes }))
      },
      async removeVersion(target, id, validFrom) {
        await guard()
        const list = target === 'item' ? state.itemPrices : target === 'service' ? state.servicePrices : state.salaries
        const versions = list[id] ?? []
        if (!versions.some((x) => x.validFrom === validFrom)) {
          throw new AppError('not_found', 'No se encontró la vigencia a eliminar.')
        }
        assertEditableVersion(validFrom)
        list[id] = versions.filter((x) => x.validFrom !== validFrom) as never
        persist(state)
      },
      async saveStaff(requestedId, input, extra) {
        await guard()
        const t = targetId(requestedId, extra?.draftId, (x) => state.staff.some((m) => m.id === x))
        const id = t.id
        const fields = {
          fullName: input.fullName,
          roleTitle: input.roleTitle,
          isTechnician: input.isTechnician,
          isActive: input.isActive,
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.hireDate !== undefined ? { hireDate: input.hireDate } : {}),
        }
        return transaction(async () => {
          if (!t.create) {
            const before = state.staff.find((m) => m.id === id)
            state.staff = state.staff.map((m) => (m.id === id ? { ...m, ...fields } : m))
            if (before && before.isTechnician !== input.isTechnician) resolveFlags(before.sourceKey, ['is_technician'])
          } else {
            state.staff.push({
              id,
              phone: null,
              hireDate: null,
              ...fields,
              hasBaseSalary: false,
              fromInitialLoad: false,
              sourceKey: null,
            })
          }
          if (extra?.compensation) await this.setCompensation(id, extra.compensation)
          return id
        })
      },
      async compensation(staffId) {
        await guard()
        const today = clinicDateKey()
        const current = [...(state.salaries[staffId] ?? [])]
          .filter((x) => x.validFrom <= today)
          .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]
        return current
          ? {
              validFrom: current.validFrom,
              monthlyBaseSalary: current.value,
              salaryDayDivisor: current.salaryDayDivisor,
              payMode: current.payMode ?? 'salario_comision',
            }
          : null
      },
      async setCompensation(staffId, input) {
        await guard()
        const validFrom = input.validFrom ?? clinicDateKey()
        assertEditableVersion(validFrom, true)
        const versions = (state.salaries[staffId] ??= [])
        const payMode = input.payMode ?? 'salario_comision'
        const monthly = payMode === 'solo_comision' ? (input.monthlyBaseSalary ?? 0) : input.monthlyBaseSalary
        const value = monthly === null ? null : monthly.toFixed(2)
        const existing = versions.find((x) => x.validFrom === validFrom)
        if (existing) Object.assign(existing, { value, salaryDayDivisor: input.salaryDayDivisor, payMode })
        else versions.push({ validFrom, value, notes: null, salaryDayDivisor: input.salaryDayDivisor, payMode })
        if (monthly !== null) {
          resolveFlags(state.staff.find((m) => m.id === staffId)?.sourceKey ?? null, ['monthly_base_salary'])
        }
        persist(state)
      },
      async commissionRules() {
        await guard()
        return state.commissionRules.map((r) => ({
          ...r,
          staffName: state.staff.find((m) => m.id === r.staffId)?.fullName ?? null,
        }))
      },
      async saveCommissionRule(id, input) {
        await guard()
        const today = clinicDateKey()
        const serviceName = state.services.find((sv) => sv.id === input.serviceId)?.name ?? null
        const itemId = input.appliesTo === 'producto' ? (input.itemId ?? null) : null
        const itemName = state.items.find((it) => it.id === itemId)?.name ?? null
        const fields = {
          name: input.name,
          appliesTo: input.appliesTo,
          rate: String(input.rate),
          serviceId: input.appliesTo === 'servicio' ? input.serviceId : null,
          serviceName: input.appliesTo === 'servicio' ? serviceName : null,
          itemId,
          itemName,
          ...(input.staffId !== undefined ? { staffId: input.staffId } : {}),
          validFrom: input.validFrom,
          ...(input.validTo !== undefined ? { validTo: input.validTo } : {}),
          notes: input.notes,
          isActive: input.isActive,
        }
        let rule: CommissionRule
        const before = id ? state.commissionRules.find((r) => r.id === id) : undefined
        const wasActive = before?.isActive ?? false
        // Réplica de guard_commission_history.
        if (!before && input.validFrom < today) {
          throw new AppError('invalid', 'Las reglas se registran con vigencia desde hoy o una fecha futura.')
        }
        if (before && before.validFrom <= today) {
          const changed =
            Number(before.rate) !== Number(fields.rate) ||
            before.appliesTo !== fields.appliesTo ||
            before.serviceId !== fields.serviceId ||
            (before.itemId ?? null) !== fields.itemId ||
            (fields.staffId !== undefined && before.staffId !== fields.staffId) ||
            before.validFrom !== fields.validFrom
          if (changed) {
            throw new AppError(
              'invalid',
              'La regla ya está vigente: para cambiar porcentaje, destino o empleado registre una nueva vigencia.',
            )
          }
          if (fields.validTo && fields.validTo < addDays(today, -1)) {
            throw new AppError('invalid', 'La fecha de cierre no puede ser anterior a ayer.')
          }
        } else if (before && input.validFrom < today) {
          throw new AppError('invalid', 'Las reglas se registran con vigencia desde hoy o una fecha futura.')
        }
        if (fields.validTo && fields.validTo < fields.validFrom) {
          throw new AppError('invalid', 'Algún dato no cumple las reglas de validación.')
        }
        // Réplica de guard_commission_overlap: una sola regla activa por alcance y fecha.
        const candidate = { staffId: null, validTo: null, ...before, ...fields }
        const unchanged =
          before?.isActive &&
          before.appliesTo === candidate.appliesTo &&
          before.serviceId === candidate.serviceId &&
          (before.itemId ?? null) === candidate.itemId &&
          before.staffId === candidate.staffId &&
          before.validFrom === candidate.validFrom &&
          before.validTo === candidate.validTo
        if (candidate.isActive && !unchanged) {
          const clash = state.commissionRules
            .filter((r) => r.id !== id && r.isActive && commissionScope(r) === commissionScope(candidate))
            .filter((r) => periodsOverlap(r.validFrom, r.validTo, candidate.validFrom, candidate.validTo))
            .sort((x, y) => x.validFrom.localeCompare(y.validFrom))[0]
          if (clash) {
            throw new AppError(
              'conflict',
              `Ya existe una regla activa con el mismo alcance en ese período («${clash.name}», desde el ${formatKey(clash.validFrom)}). Ajuste las fechas o registre una nueva vigencia de esa regla.`,
            )
          }
        }
        if (id) {
          state.commissionRules = state.commissionRules.map((r) => (r.id === id ? { ...r, ...fields } : r))
          rule = state.commissionRules.find((r) => r.id === id)!
        } else {
          rule = {
            id: newId(),
            staffId: null,
            staffName: null,
            validTo: null,
            ...fields,
            fromInitialLoad: false,
            sourceKey: null,
          }
          state.commissionRules.push(rule)
        }
        resolveFlags(rule.sourceKey, ['rate'])
        const serviceKey = state.services.find((sv) => sv.id === rule.serviceId)?.sourceKey
        const targetKey =
          rule.appliesTo === 'servicio' && serviceKey
            ? `rule:servicio-${serviceKey.slice(4)}`
            : `rule:${rule.appliesTo}`
        resolveFlags(targetKey, ['rate'])
        // Igual que en la base: una propuesta inactiva se da por revisada al activarla.
        if (rule.isActive && !wasActive) {
          resolveFlags(rule.sourceKey, ['activation'])
          resolveFlags(targetKey, ['activation'])
        }
      },
      async newCommissionVersion(id, validFrom, rate, notes) {
        await guard()
        const today = clinicDateKey()
        const old = state.commissionRules.find((r) => r.id === id)
        if (!old) throw new AppError('not_found', 'No se encontró la regla.')
        if (validFrom < today)
          throw new AppError('invalid', 'La nueva vigencia debe comenzar hoy o en una fecha futura.')
        if (validFrom <= old.validFrom) {
          throw new AppError('invalid', `La nueva vigencia debe comenzar después del ${formatKey(old.validFrom)}.`)
        }
        if (old.validTo && old.validTo < validFrom) {
          throw new AppError('invalid', 'La regla ya está cerrada; cree una regla nueva.')
        }
        // Vigencia intercalada: la nueva termina antes de la siguiente ya programada del mismo alcance.
        const next = state.commissionRules
          .filter((r) => r.id !== old.id && r.isActive && r.validFrom > old.validFrom)
          .filter((r) => commissionScope(r) === commissionScope(old))
          .map((r) => r.validFrom)
          .sort()[0]
        if (next && validFrom >= next) {
          throw new AppError(
            'invalid',
            `Ya hay una vigencia programada desde el ${formatKey(next)}; registre el cambio sobre esa vigencia.`,
          )
        }
        const nextTo = next ? addDays(next, -1) : null
        const to = [old.validTo, nextTo].filter((x): x is string => x !== null).sort()[0] ?? null
        old.validTo = addDays(validFrom, -1)
        const copy: CommissionRule = {
          ...old,
          id: newId(),
          rate: String(rate),
          validFrom,
          validTo: to,
          notes: notes ?? old.notes,
          fromInitialLoad: false,
          sourceKey: null,
        }
        state.commissionRules.push(copy)
        persist(state)
        return copy.id
      },
      async reviewFlags() {
        await guard()
        return [...state.reviewFlags]
      },
      async resolveReviewFlag(id, resolution) {
        await guard()
        state.reviewFlags = state.reviewFlags.map((f) =>
          f.id === id ? { ...f, resolvedAt: new Date().toISOString(), resolution } : f,
        )
        persist(state)
      },
    },
    subscribe() {
      // QA: los datos viven en la pestaña; no hay otros dispositivos que sincronizar.
      return () => {}
    },
    async ping() {
      await guard()
    },
  }
}
