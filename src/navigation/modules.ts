import type { Permission } from '@/types/access'
import {
  BarChart3,
  Boxes,
  CalendarDays,
  ClipboardList,
  HandCoins,
  LayoutDashboard,
  type LucideIcon,
  Receipt,
  Settings,
  ShoppingBag,
  Sparkles,
  Users,
  UserRoundCog,
  Wallet,
} from 'lucide-react'

export type ModuleId =
  | 'inicio'
  | 'agenda'
  | 'pacientes'
  | 'servicios'
  | 'ventas'
  | 'caja'
  | 'inventario'
  | 'compras'
  | 'gastos'
  | 'personal'
  | 'planilla'
  | 'reportes'
  | 'configuracion'

/** Fase del plan maestro entregada en esta versión. */
export const CURRENT_PHASE = 5

export type SectionId = 'inicio' | 'agenda' | 'caja' | 'inventario' | 'personal' | 'reportes' | 'configuracion'

export interface AppModule {
  id: ModuleId
  path: string
  label: string
  icon: LucideIcon
  /** Sección del menú principal a la que pertenece. */
  section: SectionId
  /** Fase del plan maestro en que el módulo queda operativo. */
  phase: number
  summary: string
  /** Funcionalidades esenciales según docs/PLAN_MAESTRO.md. */
  features: string[]
  /** Tecla para el atajo «g + tecla». */
  hotkey: string
}

export const MODULES: readonly AppModule[] = [
  {
    id: 'inicio',
    path: '/',
    label: 'Inicio',
    icon: LayoutDashboard,
    section: 'inicio',
    phase: 1,
    hotkey: 'i',
    summary: 'Indicadores reales del día y estado de la configuración.',
    features: [
      'Agenda y atenciones del día',
      'Ventas y cobros',
      'Gastos',
      'Stock bajo',
      'Comisiones',
      'Filtros de período',
    ],
  },
  {
    id: 'agenda',
    path: '/agenda',
    label: 'Agenda',
    icon: CalendarDays,
    section: 'agenda',
    phase: 2,
    hotkey: 'a',
    summary: 'Citas por técnico con disponibilidad, estados y conflictos de horario.',
    features: [
      'Calendario diario, semanal y mensual',
      'Columnas por técnico y duración de servicios',
      'Jornadas, descansos y ausencias',
      'Detección de conflictos de horario',
      'Reprogramación y cancelación',
      'Recordatorios internos',
    ],
  },
  {
    id: 'pacientes',
    path: '/pacientes',
    label: 'Pacientes',
    icon: Users,
    section: 'agenda',
    phase: 2,
    hotkey: 'p',
    summary: 'Registro único de pacientes con historial de citas, servicios y ventas.',
    features: [
      'Registro único y búsqueda',
      'Contactos',
      'Historial de citas, servicios y ventas',
      'Seguimiento',
      'Expediente clínico y fotos privados (ampliación)',
    ],
  },
  {
    id: 'servicios',
    path: '/servicios',
    label: 'Servicios',
    icon: Sparkles,
    section: 'agenda',
    phase: 2,
    hotkey: 's',
    summary: 'Catálogo de servicios, duración y tarifas versionadas.',
    features: [
      'Categorías y catálogo',
      'Duración',
      'Tarifas versionadas',
      'Personal habilitado',
      'Insumos asociados',
      'Estado activo/inactivo',
    ],
  },
  {
    id: 'ventas',
    path: '/ventas',
    label: 'Ventas',
    icon: ShoppingBag,
    section: 'caja',
    phase: 3,
    hotkey: 'v',
    summary: 'Cobro de servicios y productos en una sola pantalla, con pagos combinados.',
    features: [
      'Venta directa o desde la cita del día',
      'Descuento con motivo',
      'Pagos combinados (efectivo, tarjeta, transferencia)',
      'Comprobante imprimible o PDF',
      'Historial y anulación documentada',
    ],
  },
  {
    id: 'caja',
    path: '/caja',
    label: 'Caja',
    icon: Wallet,
    section: 'caja',
    phase: 4,
    hotkey: 'c',
    summary: 'Apertura, cierre y arqueo por medio de pago.',
    features: [
      'Apertura con fondo inicial',
      'Ingresos y retiros',
      'Resumen por medio de pago',
      'Cierre con arqueo y diferencia',
    ],
  },
  {
    id: 'inventario',
    path: '/inventario',
    label: 'Inventario',
    icon: Boxes,
    section: 'inventario',
    phase: 3,
    hotkey: 'n',
    summary: 'Productos comerciales e insumos clínicos: existencias, entradas, salidas y kárdex.',
    features: [
      'Existencia inicial por conteo físico',
      'Entradas con costo de compra',
      'Salidas por uso, daño, vencimiento o pérdida',
      'Ajustes por conteo y transferencias',
      'Kárdex, mínimos y alertas',
    ],
  },
  {
    id: 'compras',
    path: '/compras',
    label: 'Compras',
    icon: ClipboardList,
    section: 'inventario',
    phase: 4,
    hotkey: 'o',
    summary: 'Proveedores, compras al almacén y cuentas por pagar.',
    features: [
      'Proveedores',
      'Líneas y costos',
      'Contado o crédito',
      'Abonos y saldo pendiente',
      'Ingreso al almacén una sola vez',
    ],
  },
  {
    id: 'gastos',
    path: '/gastos',
    label: 'Gastos',
    icon: Receipt,
    section: 'caja',
    phase: 4,
    hotkey: 'e',
    summary: 'Gastos por categoría y concepto.',
    features: ['Categoría y descripción', 'Fecha, monto y medio de pago', 'Salida de caja', 'Anulación con motivo'],
  },
  {
    id: 'personal',
    path: '/personal',
    label: 'Personal',
    icon: UserRoundCog,
    section: 'personal',
    phase: 5,
    hotkey: 't',
    summary: 'Empleados y técnicos, salarios, horarios y servicios que atiende cada uno.',
    features: [
      'Empleados y técnicos',
      'Horarios y especialidades',
      'Contratos y salarios',
      'Asistencia',
      'Altas y bajas',
    ],
  },
  {
    id: 'planilla',
    path: '/planilla',
    label: 'Planilla',
    icon: HandCoins,
    section: 'personal',
    phase: 5,
    hotkey: 'l',
    summary: 'Planilla mensual o quincenal con comisiones, adelantos y comprobantes.',
    features: [
      'Mes o quincena',
      'Salario, comisiones y extras',
      'Adelantos y deducciones',
      'Aprobación y pago',
      'Comprobante salarial',
    ],
  },
  {
    id: 'reportes',
    path: '/reportes',
    label: 'Reportes',
    icon: BarChart3,
    section: 'reportes',
    phase: 3,
    hotkey: 'r',
    summary: 'Ventas, compras, gastos, inventario y comisiones por período.',
    features: [
      'Ventas por día, técnico, servicio, producto y medio de pago',
      'Existencias, movimientos y rotación',
      'Comisiones por empleado',
      'Impresión, PDF y Excel',
    ],
  },
  {
    id: 'configuracion',
    path: '/configuracion',
    label: 'Configuración',
    icon: Settings,
    section: 'configuracion',
    phase: 1,
    hotkey: 'x',
    summary: 'Datos de la clínica, sucursal, almacén, medios de pago y datos iniciales.',
    features: [
      'Datos de la clínica',
      'Sucursales',
      'Almacenes',
      'Medios de pago',
      'Administrador',
      'Carga inicial y respaldo',
    ],
  },
]

export function getModule(id: ModuleId): AppModule {
  const found = MODULES.find((m) => m.id === id)
  if (!found) throw new Error(`Módulo desconocido: ${id}`)
  return found
}

export interface AppSection {
  id: SectionId
  label: string
  icon: LucideIcon
  /** Módulos de la sección; el primero es la pantalla de entrada. */
  modules: ModuleId[]
}

/**
 * Menú principal: seis secciones de trabajo y Configuración como acceso secundario.
 * Los módulos conservan sus rutas; la sección solo los agrupa.
 */
export const SECTIONS: readonly AppSection[] = [
  { id: 'inicio', label: 'Inicio', icon: LayoutDashboard, modules: ['inicio'] },
  { id: 'agenda', label: 'Agenda', icon: CalendarDays, modules: ['agenda', 'pacientes', 'servicios'] },
  { id: 'caja', label: 'Caja y ventas', icon: Wallet, modules: ['ventas', 'caja', 'gastos'] },
  { id: 'inventario', label: 'Inventario', icon: Boxes, modules: ['inventario', 'compras'] },
  { id: 'personal', label: 'Personal', icon: UserRoundCog, modules: ['personal', 'planilla'] },
  { id: 'reportes', label: 'Reportes', icon: BarChart3, modules: ['reportes'] },
  { id: 'configuracion', label: 'Configuración', icon: Settings, modules: ['configuracion'] },
]

/** Secciones del menú principal (sin Configuración, que va aparte). */
export const MAIN_SECTIONS = SECTIONS.filter((s) => s.id !== 'configuracion')

export function getSection(id: SectionId): AppSection {
  const found = SECTIONS.find((s) => s.id === id)
  if (!found) throw new Error(`Sección desconocida: ${id}`)
  return found
}

/** Ruta de entrada de una sección (su primer módulo). */
export function sectionPath(section: AppSection): string {
  return getModule(section.modules[0]!).path
}

/** Secciones con sus módulos, en orden de menú. */
export function groupedModules(): { section: AppSection; modules: AppModule[] }[] {
  return SECTIONS.map((section) => ({ section, modules: section.modules.map(getModule) }))
}

/** Sección activa para una ruta. */
export function sectionForPath(pathname: string): AppSection | undefined {
  const m = moduleForPath(pathname)
  return m ? getSection(m.section) : undefined
}

/** Barra inferior del teléfono: cuatro accesos directos más «Más». */
export const MOBILE_TABS: readonly { id: string; label: string; path: string; icon: LucideIcon }[] = [
  { id: 'inicio', label: 'Inicio', path: '/', icon: LayoutDashboard },
  { id: 'agenda', label: 'Agenda', path: '/agenda', icon: CalendarDays },
  { id: 'cobrar', label: 'Cobrar', path: '/ventas', icon: ShoppingBag },
  { id: 'pacientes', label: 'Pacientes', path: '/pacientes', icon: Users },
]

/** Módulo activo para una ruta (coincidencia por prefijo, Inicio solo exacto). */
export function moduleForPath(pathname: string): AppModule | undefined {
  if (pathname === '/' || pathname === '') return getModule('inicio')
  return MODULES.find((m) => m.path !== '/' && (pathname === m.path || pathname.startsWith(`${m.path}/`)))
}

export interface QuickAction {
  id: string
  label: string
  module: ModuleId
  /** Valor del parámetro `?nuevo=` que recibe el módulo. */
  intent: string
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  { id: 'nueva-cita', label: 'Nueva cita', module: 'agenda', intent: 'cita' },
  { id: 'nuevo-cobro', label: 'Cobrar', module: 'ventas', intent: 'cobro' },
  { id: 'nueva-compra', label: 'Nueva compra', module: 'compras', intent: 'compra' },
  { id: 'nuevo-gasto', label: 'Registrar gasto', module: 'gastos', intent: 'gasto' },
  { id: 'entrada-inventario', label: 'Entrada de inventario', module: 'inventario', intent: 'entrada' },
]

/** Permiso de cada acción rápida (más estricto que ver el módulo). */
export const QUICK_ACTION_PERMISSION: Record<string, Permission> = {
  'nueva-cita': 'agenda.write',
  'nuevo-cobro': 'sales.write',
  'nueva-compra': 'finance.write',
  'nuevo-gasto': 'finance.write',
  'entrada-inventario': 'finance.write',
}

export const allowedQuickActions = (can: CanFn) =>
  QUICK_ACTIONS.filter((a) => can(QUICK_ACTION_PERMISSION[a.id] ?? 'finance.write'))

/** Pestañas del teléfono permitidas (Cobrar exige permiso de venta). */
export function allowedMobileTabs(can: CanFn) {
  const needs: Record<string, ModuleId> = {
    inicio: 'inicio',
    agenda: 'agenda',
    cobrar: 'ventas',
    pacientes: 'pacientes',
  }
  return MOBILE_TABS.filter((t) => canOpenModule(needs[t.id] ?? 'inicio', can))
}

export function quickActionHref(action: QuickAction): string {
  return `${getModule(action.module).path}?nuevo=${action.intent}`
}

/**
 * Permiso mínimo para entrar a cada módulo. Es solo una ayuda de la interfaz: el acceso real lo
 * deciden RLS y las funciones del backend. Configuración es accesible para todos (cada usuario
 * administra su cuenta); sus demás pestañas exigen permisos propios.
 */
export const MODULE_PERMISSION: Record<ModuleId, Permission | null> = {
  inicio: null,
  agenda: 'agenda.read',
  pacientes: 'patients.read',
  servicios: 'catalog.read',
  ventas: 'sales.read',
  caja: 'cash.read',
  inventario: 'inventory.read',
  compras: 'finance.read',
  gastos: 'finance.read',
  personal: 'payroll.read',
  planilla: 'payroll.read',
  reportes: 'finance.read',
  configuracion: null,
}

export type CanFn = (permission: Permission) => boolean

export const canOpenModule = (id: ModuleId, can: CanFn) => {
  const required = MODULE_PERMISSION[id]
  return required === null || can(required)
}

/** Secciones con al menos un módulo permitido, y solo con sus módulos permitidos. */
export function visibleSections(can: CanFn): AppSection[] {
  return SECTIONS.map((s) => ({ ...s, modules: s.modules.filter((m) => canOpenModule(m, can)) })).filter(
    (s) => s.modules.length > 0,
  )
}

export function visibleGroupedModules(can: CanFn): { section: AppSection; modules: AppModule[] }[] {
  return visibleSections(can).map((section) => ({ section, modules: section.modules.map(getModule) }))
}
