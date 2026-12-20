import {
  useBranches,
  useItems,
  usePaymentMethods,
  useServices,
  useSettings,
  useStaff,
  useWarehouses,
} from '@/data/queries'
import type { ModuleId } from '@/navigation/modules'

export type CheckId =
  | 'clinica'
  | 'sucursal'
  | 'almacen'
  | 'medios'
  | 'personal'
  | 'tecnicos'
  | 'salarios'
  | 'servicios'
  | 'duraciones'
  | 'tarifas'
  | 'productos'
  | 'precios'
  | 'suministros'

export interface ReadinessCheck {
  id: CheckId
  label: string
  /** null = no se pudo determinar (cargando o error). */
  done: boolean | null
  detail: string
  href: string
  /** Se completa con la carga inicial autorizada, no manualmente en la fase 1. */
  viaInitialLoad?: boolean
}

export const MODULE_REQUIREMENTS: Record<ModuleId, CheckId[]> = {
  inicio: [],
  agenda: ['tecnicos', 'servicios', 'duraciones'],
  pacientes: ['sucursal'],
  servicios: ['servicios', 'duraciones', 'tarifas'],
  ventas: ['medios', 'tarifas', 'almacen', 'precios'],
  caja: ['sucursal', 'medios'],
  inventario: ['almacen', 'productos', 'suministros'],
  compras: ['almacen', 'suministros'],
  gastos: ['medios'],
  personal: ['personal', 'tecnicos'],
  planilla: ['personal', 'salarios'],
  reportes: [],
  configuracion: [],
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Estado de configuración calculado exclusivamente a partir de datos reales. */
export function useReadiness() {
  const settings = useSettings()
  const branches = useBranches()
  const warehouses = useWarehouses()
  const payments = usePaymentMethods()
  const staff = useStaff()
  const services = useServices()
  const items = useItems()

  const queries = [settings, branches, warehouses, payments, staff, services, items]
  const isPending = queries.some((q) => q.isPending)
  const isError = queries.some((q) => q.isError)

  const activeStaff = staff.data?.filter((s) => s.isActive)
  const activeServices = services.data?.filter((s) => s.isActive)
  const activeProducts = items.data?.filter((i) => i.isActive && i.kind === 'producto')
  const activeSupplies = items.data?.filter((i) => i.isActive && i.kind === 'suministro')

  const checks: Record<CheckId, ReadinessCheck> = {
    clinica: {
      id: 'clinica',
      label: 'Datos de contacto de la clínica',
      done: settings.data ? Boolean(settings.data.phone && settings.data.address) : null,
      detail: settings.data
        ? settings.data.phone && settings.data.address
          ? 'Teléfono y dirección registrados.'
          : 'Falta teléfono o dirección para los comprobantes.'
        : '—',
      href: '/configuracion/clinica',
    },
    sucursal: count(branches.data?.filter((b) => b.isActive).length, {
      id: 'sucursal',
      label: 'Sucursal activa',
      href: '/configuracion/sucursales',
      some: (n) => plural(n, 'sucursal activa', 'sucursales activas'),
      none: 'Registre al menos una sucursal.',
    }),
    almacen: count(warehouses.data?.filter((w) => w.isActive).length, {
      id: 'almacen',
      label: 'Almacén configurado',
      href: '/configuracion/almacenes',
      some: (n) => plural(n, 'almacén activo', 'almacenes activos'),
      none: 'Registre los almacenes de venta y de uso clínico.',
    }),
    medios: count(payments.data?.filter((p) => p.isActive).length, {
      id: 'medios',
      label: 'Medios de pago',
      href: '/configuracion/medios-de-pago',
      some: (n) => plural(n, 'medio de pago activo', 'medios de pago activos'),
      none: 'Defina los medios de pago aceptados.',
    }),
    personal: count(activeStaff?.length, {
      id: 'personal',
      label: 'Personal cargado',
      href: '/personal',
      some: (n) => plural(n, 'persona activa', 'personas activas'),
      none: 'Se carga desde la fuente aprobada.',
      viaInitialLoad: true,
    }),
    tecnicos: count(activeStaff?.filter((s) => s.isTechnician).length, {
      id: 'tecnicos',
      label: 'Técnicos habilitados',
      href: '/personal',
      some: (n) => plural(n, 'técnico activo', 'técnicos activos'),
      none: 'No hay técnicos activos registrados.',
      viaInitialLoad: true,
    }),
    salarios: missing(activeStaff, (s) => !s.hasBaseSalary, {
      id: 'salarios',
      label: 'Base salarial definida',
      href: '/personal',
      ok: 'Todo el personal activo tiene base salarial.',
      pending: (n) => `${plural(n, 'persona', 'personas')} sin base salarial (validar con la fuente).`,
      empty: 'Sin personal cargado.',
    }),
    servicios: count(activeServices?.length, {
      id: 'servicios',
      label: 'Catálogo de servicios',
      href: '/servicios',
      some: (n) => plural(n, 'servicio activo', 'servicios activos'),
      none: 'Se carga desde la fuente aprobada.',
      viaInitialLoad: true,
    }),
    duraciones: missing(activeServices, (s) => s.durationMinutes === null, {
      id: 'duraciones',
      label: 'Duración de servicios',
      href: '/servicios',
      ok: 'Todos los servicios activos tienen duración.',
      pending: (n) => `${plural(n, 'servicio', 'servicios')} sin duración definida.`,
      empty: 'Sin servicios cargados.',
    }),
    tarifas: missing(activeServices, (s) => s.currentPrice === null, {
      id: 'tarifas',
      label: 'Tarifas de servicios',
      href: '/servicios',
      ok: 'Todos los servicios activos tienen tarifa vigente.',
      pending: (n) => `${plural(n, 'servicio', 'servicios')} sin tarifa vigente (pendiente de confirmar).`,
      empty: 'Sin servicios cargados.',
    }),
    productos: count(activeProducts?.length, {
      id: 'productos',
      label: 'Productos comerciales',
      href: '/inventario',
      some: (n) => plural(n, 'producto activo', 'productos activos'),
      none: 'Se carga desde la fuente aprobada.',
      viaInitialLoad: true,
    }),
    precios: missing(activeProducts, (i) => i.currentPrice === null, {
      id: 'precios',
      label: 'Precios de productos',
      href: '/inventario',
      ok: 'Todos los productos activos tienen precio vigente.',
      pending: (n) => `${plural(n, 'producto', 'productos')} sin precio vigente.`,
      empty: 'Sin productos cargados.',
    }),
    suministros: count(activeSupplies?.length, {
      id: 'suministros',
      label: 'Suministros clínicos',
      href: '/inventario',
      some: (n) => plural(n, 'suministro activo', 'suministros activos'),
      none: 'Se carga desde la fuente aprobada.',
      viaInitialLoad: true,
    }),
  }

  return { checks, isPending, isError, refetch: () => queries.forEach((q) => void q.refetch()) }
}

function count(
  n: number | undefined,
  o: { id: CheckId; label: string; href: string; some: (n: number) => string; none: string; viaInitialLoad?: boolean },
): ReadinessCheck {
  return {
    id: o.id,
    label: o.label,
    href: o.href,
    viaInitialLoad: o.viaInitialLoad,
    done: n === undefined ? null : n > 0,
    detail: n === undefined ? '—' : n > 0 ? o.some(n) : o.none,
  }
}

function missing<T>(
  rows: T[] | undefined,
  isMissing: (row: T) => boolean,
  o: { id: CheckId; label: string; href: string; ok: string; pending: (n: number) => string; empty: string },
): ReadinessCheck {
  if (rows === undefined) return { id: o.id, label: o.label, href: o.href, done: null, detail: '—' }
  if (rows.length === 0) return { id: o.id, label: o.label, href: o.href, done: false, detail: o.empty }
  const n = rows.filter(isMissing).length
  return { id: o.id, label: o.label, href: o.href, done: n === 0, detail: n === 0 ? o.ok : o.pending(n) }
}
