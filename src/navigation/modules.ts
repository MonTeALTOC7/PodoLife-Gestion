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
export const CURRENT_PHASE = 2

export type ModuleGroup = 'general' | 'atencion' | 'comercial' | 'operacion' | 'equipo' | 'sistema'

export interface AppModule {
  id: ModuleId
  path: string
  label: string
  icon: LucideIcon
  group: ModuleGroup
  /** Fase del plan maestro en que el módulo queda operativo. */
  phase: number
  summary: string
  /** Funcionalidades esenciales según docs/PLAN_MAESTRO.md. */
  features: string[]
  /** Tecla para el atajo «g + tecla». */
  hotkey: string
  /** Visible en la barra inferior del teléfono. */
  mobilePrimary?: boolean
}

export const MODULE_GROUP_LABELS: Record<ModuleGroup, string> = {
  general: 'General',
  atencion: 'Atención',
  comercial: 'Comercial',
  operacion: 'Inventario y compras',
  equipo: 'Equipo',
  sistema: 'Sistema',
}

export const MODULES: readonly AppModule[] = [
  {
    id: 'inicio',
    path: '/',
    label: 'Inicio',
    icon: LayoutDashboard,
    group: 'general',
    phase: 1,
    hotkey: 'i',
    mobilePrimary: true,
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
    group: 'atencion',
    phase: 2,
    hotkey: 'a',
    mobilePrimary: true,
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
    group: 'atencion',
    phase: 2,
    hotkey: 'p',
    mobilePrimary: true,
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
    group: 'atencion',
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
    group: 'comercial',
    phase: 3,
    hotkey: 'v',
    mobilePrimary: true,
    summary: 'Cobro de servicios y productos con pagos parciales o mixtos.',
    features: [
      'Venta directa o desde cita',
      'Descuento autorizado',
      'Pagos parciales y mixtos',
      'Crédito y abonos',
      'Comprobante interno',
      'Anulación documentada',
    ],
  },
  {
    id: 'caja',
    path: '/caja',
    label: 'Caja',
    icon: Wallet,
    group: 'comercial',
    phase: 4,
    hotkey: 'c',
    summary: 'Apertura, cierre y arqueo por medio de pago.',
    features: [
      'Apertura y cierre',
      'Medios de pago',
      'Cobros y pagos',
      'Arqueos y diferencias',
      'Separación de ingresos devengados y efectivo',
    ],
  },
  {
    id: 'inventario',
    path: '/inventario',
    label: 'Inventario',
    icon: Boxes,
    group: 'operacion',
    phase: 3,
    hotkey: 'n',
    summary: 'Productos comerciales y suministros clínicos con kardex por almacén.',
    features: [
      'SKU y unidades',
      'Almacenes configurables',
      'Entradas, consumo, traslados, devoluciones y ajustes',
      'Kardex y mínimos',
      'Lotes y vencimiento',
      'Conteo físico',
    ],
  },
  {
    id: 'compras',
    path: '/compras',
    label: 'Compras',
    icon: ClipboardList,
    group: 'operacion',
    phase: 4,
    hotkey: 'o',
    summary: 'Proveedores, pedidos, recepción y cuentas por pagar.',
    features: [
      'Proveedores',
      'Pedidos y recepción',
      'Líneas y costos',
      'Contado o crédito',
      'Facturas y pagos pendientes',
      'Ingreso al almacén una sola vez',
    ],
  },
  {
    id: 'gastos',
    path: '/gastos',
    label: 'Gastos',
    icon: Receipt,
    group: 'operacion',
    phase: 4,
    hotkey: 'e',
    summary: 'Gastos por categoría y concepto con comprobantes.',
    features: ['Categorías y conceptos', 'Fecha y monto', 'Comprobantes', 'Pagos', 'Sin duplicar compras ni adelantos'],
  },
  {
    id: 'personal',
    path: '/personal',
    label: 'Personal',
    icon: UserRoundCog,
    group: 'equipo',
    phase: 5,
    hotkey: 't',
    summary: 'Empleados y técnicos, horarios, especialidades y contratos.',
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
    group: 'equipo',
    phase: 5,
    hotkey: 'l',
    summary: 'Períodos de pago con comisiones configurables, adelantos y préstamos.',
    features: [
      'Períodos',
      'Salario y extras',
      'Comisiones configurables',
      'Adelantos, préstamos y deducciones',
      'Aprobación y pago',
      'Historial y comprobantes',
    ],
  },
  {
    id: 'reportes',
    path: '/reportes',
    label: 'Reportes',
    icon: BarChart3,
    group: 'sistema',
    phase: 6,
    hotkey: 'r',
    summary: 'Reportes por técnico, período, caja, kardex y planilla.',
    features: [
      'Servicios y ventas por técnico y período',
      'Caja, compras y gastos',
      'Kardex',
      'Cuentas por cobrar y pagar',
      'Planilla',
      'Exportación PDF y Excel',
    ],
  },
  {
    id: 'configuracion',
    path: '/configuracion',
    label: 'Configuración',
    icon: Settings,
    group: 'sistema',
    phase: 1,
    hotkey: 'x',
    summary: 'Datos de la clínica, sucursales, almacenes, medios de pago y carga inicial.',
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

export function groupedModules(): { group: ModuleGroup; label: string; modules: AppModule[] }[] {
  const order: ModuleGroup[] = ['general', 'atencion', 'comercial', 'operacion', 'equipo', 'sistema']
  return order.map((group) => ({
    group,
    label: MODULE_GROUP_LABELS[group],
    modules: MODULES.filter((m) => m.group === group),
  }))
}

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
  { id: 'nuevo-cobro', label: 'Nuevo cobro', module: 'ventas', intent: 'cobro' },
  { id: 'nueva-compra', label: 'Nueva compra', module: 'compras', intent: 'compra' },
  { id: 'nuevo-gasto', label: 'Nuevo gasto', module: 'gastos', intent: 'gasto' },
  { id: 'entrada-inventario', label: 'Entrada de inventario', module: 'inventario', intent: 'entrada' },
]

export function quickActionHref(action: QuickAction): string {
  return `${getModule(action.module).path}?nuevo=${action.intent}`
}
