/**
 * Fuente de datos FICTICIA para QA y demostraciones locales.
 * Solo se incluye en el bundle cuando se compila con `--mode qa`.
 * Escenarios por parámetro de URL al cargar: ?qa=vacio | ?qa=error.
 */
import type {
  Branch,
  BranchInput,
  ClinicSettings,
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
  services: ServiceRow[]
  items: ItemRow[]
  importRuns: ImportRun[]
}

const STATE_KEY = 'podolife-qa-state'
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
      services: [],
      items: [],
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
      },
      {
        id: 'qa-s2',
        fullName: 'Técnico Demo B',
        roleTitle: 'Podólogo(a)',
        isTechnician: true,
        isActive: true,
        hasBaseSalary: false,
        fromInitialLoad: true,
      },
      {
        id: 'qa-s3',
        fullName: 'Recepción Demo',
        roleTitle: 'Recepción',
        isTechnician: false,
        isActive: true,
        hasBaseSalary: true,
        fromInitialLoad: false,
      },
    ],
    services: [
      {
        id: 'qa-sv1',
        name: 'Servicio demo con tarifa',
        categoryName: 'Categoría demo',
        durationMinutes: 45,
        currentPrice: '100.00',
        isActive: true,
        fromInitialLoad: true,
      },
      {
        id: 'qa-sv2',
        name: 'Servicio demo sin tarifa',
        categoryName: 'Categoría demo',
        durationMinutes: null,
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
      },
      {
        id: 'qa-sv3',
        name: 'Servicio demo inactivo',
        categoryName: null,
        durationMinutes: 30,
        currentPrice: '50.00',
        isActive: false,
        fromInitialLoad: false,
      },
    ],
    items: [
      {
        id: 'qa-i1',
        sku: 'QA-PROD-1',
        name: 'Producto demo',
        kind: 'producto',
        unitName: 'Unidad',
        minStock: '2',
        currentPrice: '75.00',
        isActive: true,
        fromInitialLoad: true,
      },
      {
        id: 'qa-i2',
        sku: null,
        name: 'Producto demo sin precio',
        kind: 'producto',
        unitName: 'Frasco',
        minStock: null,
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
      },
      {
        id: 'qa-i3',
        sku: 'QA-SUM-1',
        name: 'Suministro demo',
        kind: 'suministro',
        unitName: 'Caja',
        minStock: '1',
        currentPrice: null,
        isActive: true,
        fromInitialLoad: true,
      },
    ],
    importRuns: [],
  }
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
        return [...state.staff]
      },
      async services() {
        await guard()
        return [...state.services]
      },
      async items() {
        await guard()
        return [...state.items]
      },
      async importRuns() {
        await guard()
        return [...state.importRuns]
      },
    },
    async ping() {
      await guard()
    },
  }
}
