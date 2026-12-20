/**
 * Fuente de datos FICTICIA para QA y demostraciones locales.
 * Solo se incluye en el bundle cuando se compila con `--mode qa`.
 * Escenarios por parámetro de URL al cargar: ?qa=vacio | ?qa=error.
 */
import { clinicDateKey } from '@/lib/format'
import type {
  Branch,
  BranchInput,
  ClinicSettings,
  CommissionRule,
  Compensation,
  ImportRun,
  ItemRow,
  PaymentMethod,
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

type Scenario = 'demo' | 'vacio' | 'error'

interface QaState {
  scenario: Scenario
  settings: ClinicSettings
  branches: Branch[]
  warehouses: Warehouse[]
  paymentMethods: PaymentMethod[]
  staff: StaffMember[]
  compensation: Record<string, Compensation>
  services: ServiceRow[]
  items: ItemRow[]
  commissionRules: CommissionRule[]
  reviewFlags: ReviewFlag[]
  importRuns: ImportRun[]
}

const QA_UNITS: Unit[] = [
  { code: 'caja', name: 'Caja' },
  { code: 'frasco', name: 'Frasco' },
  { code: 'unidad', name: 'Unidad' },
]

const STATE_KEY = 'podolife-qa-state-v2'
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
  if (scenario !== 'demo') {
    return {
      scenario,
      settings,
      branches: [],
      warehouses: [],
      paymentMethods: [],
      staff: [],
      compensation: {},
      services: [],
      items: [],
      commissionRules: [],
      reviewFlags: [],
      importRuns: [],
    }
  }
  return {
    scenario,
    settings: { ...settings, phone: '0000-0000', address: 'Dirección ficticia de prueba' },
    branches: [
      { id: 'qa-b1', code: 'QA-CENTRAL', name: 'Sucursal Demo QA', address: null, phone: null, isActive: true },
    ],
    warehouses: [
      { id: 'qa-w1', branchId: 'qa-b1', code: 'QA-VITRINA', name: 'Vitrina demo', purpose: 'venta', isActive: true },
      {
        id: 'qa-w2',
        branchId: 'qa-b1',
        code: 'QA-CLINICO',
        name: 'Bodega clínica demo',
        purpose: 'clinico',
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
        hasBaseSalary: true,
        fromInitialLoad: false,
        sourceKey: null,
      },
    ],
    compensation: {
      'qa-s1': { validFrom: '2026-06-15', monthlyBaseSalary: '1000.00', salaryDayDivisor: 30 },
      'qa-s2': { validFrom: '2026-06-15', monthlyBaseSalary: null, salaryDayDivisor: 30 },
      'qa-s3': { validFrom: '2026-06-15', monthlyBaseSalary: '900.00', salaryDayDivisor: 30 },
    },
    services: [
      {
        id: 'qa-sv1',
        name: 'Servicio demo con tarifa',
        categoryName: 'Categoría demo',
        durationMinutes: 45,
        currentPrice: '100.00',
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'srv:qa-con-tarifa',
      },
      {
        id: 'qa-sv2',
        name: 'Servicio demo sin tarifa',
        categoryName: 'Categoría demo',
        durationMinutes: null,
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
        sourceKey: 'srv:qa-sin-tarifa',
      },
      {
        id: 'qa-sv3',
        name: 'Servicio demo inactivo',
        categoryName: null,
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
  return value === 'vacio' || value === 'error' || value === 'demo' ? value : null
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

const delay = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms))
const newId = () => `qa-${Math.random().toString(36).slice(2, 10)}`

export function createQaGateway(): DataGateway {
  const state = loadState()
  const listeners = new Set<(u: SessionUser | null) => void>()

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
        if (
          password !== QA_CREDENTIALS.password ||
          (normalized !== QA_CREDENTIALS.email && normalized !== QA_NO_ACCESS_EMAIL)
        ) {
          throw new AppError('auth', 'Correo o contraseña incorrectos.')
        }
        const user = { id: normalized === QA_CREDENTIALS.email ? 'qa-admin' : 'qa-noadmin', email: normalized }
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
    catalog: {
      async staff() {
        await guard()
        return state.staff.map((m) => ({
          ...m,
          hasBaseSalary: Boolean(state.compensation[m.id]?.monthlyBaseSalary),
        }))
      },
      async services() {
        await guard()
        return [...state.services]
      },
      async items() {
        await guard()
        return [...state.items]
      },
      async units() {
        await guard()
        return [...QA_UNITS]
      },
      async importRuns() {
        await guard()
        return [...state.importRuns]
      },
      async saveItem(id, input) {
        await guard()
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
        if (id) {
          state.items = state.items.map((i) => (i.id === id ? { ...i, ...fields } : i))
        } else {
          id = newId()
          state.items.push({ id, ...fields, currentPrice: null, fromInitialLoad: false, sourceKey: null })
        }
        persist(state)
        return id
      },
      async setItemPrice(itemId, price) {
        await guard()
        const item = state.items.find((i) => i.id === itemId)
        if (!item) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        item.currentPrice = price.toFixed(2)
        resolveFlags(item.sourceKey, ['sale_price'])
      },
      async saveService(id, input) {
        await guard()
        if (id) {
          state.services = state.services.map((sv) => (sv.id === id ? { ...sv, ...input } : sv))
          const service = state.services.find((sv) => sv.id === id)
          if (input.durationMinutes !== null) resolveFlags(service?.sourceKey ?? null, ['duration_minutes'])
        } else {
          id = newId()
          state.services.push({
            id,
            ...input,
            categoryName: null,
            currentPrice: null,
            fromInitialLoad: false,
            sourceKey: null,
          })
        }
        persist(state)
        return id
      },
      async setServicePrice(serviceId, price) {
        await guard()
        const service = state.services.find((sv) => sv.id === serviceId)
        if (!service) throw new AppError('not_found', 'No se encontró el registro solicitado.')
        service.currentPrice = price.toFixed(2)
        resolveFlags(service.sourceKey, ['price'])
      },
      async saveStaff(id, input) {
        await guard()
        if (id) {
          const before = state.staff.find((m) => m.id === id)
          state.staff = state.staff.map((m) => (m.id === id ? { ...m, ...input } : m))
          if (before && before.isTechnician !== input.isTechnician) resolveFlags(before.sourceKey, ['is_technician'])
        } else {
          id = newId()
          state.staff.push({ id, ...input, hasBaseSalary: false, fromInitialLoad: false, sourceKey: null })
        }
        persist(state)
        return id
      },
      async compensation(staffId) {
        await guard()
        return state.compensation[staffId] ?? null
      },
      async setCompensation(staffId, input) {
        await guard()
        state.compensation[staffId] = {
          validFrom: clinicDateKey(),
          monthlyBaseSalary: input.monthlyBaseSalary === null ? null : input.monthlyBaseSalary.toFixed(2),
          salaryDayDivisor: input.salaryDayDivisor,
        }
        if (input.monthlyBaseSalary !== null) {
          resolveFlags(state.staff.find((m) => m.id === staffId)?.sourceKey ?? null, ['monthly_base_salary'])
        }
        persist(state)
      },
      async commissionRules() {
        await guard()
        return [...state.commissionRules]
      },
      async saveCommissionRule(id, input) {
        await guard()
        const serviceName = state.services.find((sv) => sv.id === input.serviceId)?.name ?? null
        const fields = {
          name: input.name,
          appliesTo: input.appliesTo,
          rate: String(input.rate),
          serviceId: input.appliesTo === 'servicio' ? input.serviceId : null,
          serviceName: input.appliesTo === 'servicio' ? serviceName : null,
          validFrom: input.validFrom,
          notes: input.notes,
          isActive: input.isActive,
        }
        let rule: CommissionRule
        const wasActive = id ? state.commissionRules.find((r) => r.id === id)?.isActive : false
        if (id) {
          state.commissionRules = state.commissionRules.map((r) => (r.id === id ? { ...r, ...fields } : r))
          rule = state.commissionRules.find((r) => r.id === id)!
        } else {
          rule = { id: newId(), ...fields, validTo: null, fromInitialLoad: false, sourceKey: null }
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
