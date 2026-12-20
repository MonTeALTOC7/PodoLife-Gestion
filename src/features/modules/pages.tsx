import { ModulePage } from './ModulePage'

export function PacientesPage() {
  return (
    <ModulePage
      id="pacientes"
      emptyTitle="Aún no hay pacientes registrados"
      emptyDescription="Los pacientes se registran desde la agenda o directamente aquí a partir de la fase 2. No se importan pacientes históricos."
    />
  )
}

export function VentasPage() {
  return (
    <ModulePage
      id="ventas"
      emptyTitle="Aún no hay ventas registradas"
      emptyDescription="Las ventas de servicios y productos se registrarán en la fase 3, con precio congelado por línea y transacción atómica. No se importan ventas históricas."
    />
  )
}

export function CajaPage() {
  return (
    <ModulePage
      id="caja"
      emptyTitle="No hay cajas abiertas"
      emptyDescription="La apertura, el cierre y el arqueo de caja se habilitan en la fase 4, usando los medios de pago configurados."
    />
  )
}

export function ComprasPage() {
  return (
    <ModulePage
      id="compras"
      emptyTitle="Aún no hay compras registradas"
      emptyDescription="Proveedores, pedidos, recepción en almacén y cuentas por pagar se habilitan en la fase 4."
    />
  )
}

export function GastosPage() {
  return (
    <ModulePage
      id="gastos"
      emptyTitle="Aún no hay gastos registrados"
      emptyDescription="El registro de gastos por categoría y concepto, con comprobantes y pagos, se habilita en la fase 4. No se importan gastos históricos."
    />
  )
}

export function PlanillaPage() {
  return (
    <ModulePage
      id="planilla"
      emptyTitle="Aún no hay períodos de planilla"
      emptyDescription="Los períodos, comisiones por regla, adelantos, préstamos, aprobación y pago se habilitan en la fase 5. Las reglas laborales y fiscales se validan antes de automatizarlas."
    />
  )
}

export function ReportesPage() {
  return (
    <ModulePage
      id="reportes"
      emptyTitle="Los reportes se generan con datos reales"
      emptyDescription="Los reportes y exportaciones PDF/Excel se habilitan en la fase 6, cuando existan operaciones registradas. No se muestran cifras de ejemplo."
    />
  )
}
