import { ModulePage } from './ModulePage'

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
