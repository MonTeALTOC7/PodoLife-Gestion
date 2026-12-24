import type { ManagementReport } from '@/types/operations'

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export const FLOW_LABEL: Record<string, string> = {
  venta: 'Cobros de ventas',
  anulacion_venta: 'Devoluciones por ventas anuladas',
  gasto: 'Gastos',
  anulacion_gasto: 'Gastos anulados',
  pago_compra: 'Pagos a proveedores',
  reversa_compra: 'Compras anuladas',
  adelanto: 'Adelantos al personal',
  anulacion_adelanto: 'Adelantos anulados',
  pago_planilla: 'Pagos de planilla',
  aporte_propietario: 'Aportes del propietario',
  traslado_entrada: 'Traslados recibidos',
  otro_ingreso: 'Otros ingresos',
  retiro_propietario: 'Retiros del propietario',
  traslado_salida: 'Depósitos y traslados enviados',
  otro_egreso: 'Otras salidas',
  ingreso_sin_clasificar: 'Ingresos sin clasificar (anteriores)',
  egreso_sin_clasificar: 'Retiros sin clasificar (anteriores)',
}

export interface FlowRow {
  concept: string
  method: string
  in: number
  out: number
  net: number
}

export function cashFlowRows(flows: ManagementReport['flows']): FlowRow[] {
  return flows.map((f) => {
    const n = Number(f.amount)
    return {
      concept: FLOW_LABEL[f.concept] ?? f.concept,
      method: f.method,
      in: n > 0 ? n : 0,
      out: n < 0 ? -n : 0,
      net: n,
    }
  })
}

export function cashTotals(flows: ManagementReport['flows']) {
  const rows = cashFlowRows(flows)
  return {
    in: r2(rows.reduce((a, r) => a + r.in, 0)),
    out: r2(rows.reduce((a, r) => a + r.out, 0)),
    net: r2(rows.reduce((a, r) => a + r.net, 0)),
  }
}

/** Ventas menos costos, gastos, salarios y comisiones. Las compras no restan. */
export function operatingResult(results: ManagementReport['results']) {
  const lines = [
    { concept: 'Ventas', amount: Number(results.sales) },
    { concept: '(−) Costo de productos vendidos', amount: -Number(results.productCost) },
    { concept: '(−) Insumos consumidos y mermas', amount: -Number(results.suppliesCost) },
    { concept: '(−) Gastos de operación', amount: -Number(results.expenses) },
    { concept: '(−) Salarios, extras y bonos', amount: -Number(results.salaries) },
    { concept: '(−) Comisiones', amount: -Number(results.commissions) },
  ].map((l) => ({ ...l, amount: l.amount || 0 }))
  const value = r2(lines.reduce((a, l) => a + l.amount, 0))
  return { lines, value, outlays: r2(Number(results.sales) - value) }
}
