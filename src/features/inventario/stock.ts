/** Resumen de existencias por artículo para la vista sencilla de inventario. */
import type { CostStatus, ItemKind, StockRow } from '@/types/domain'

export type StockState = 'sin_conteo' | 'agotado' | 'bajo_minimo' | 'disponible'

export interface ItemStock {
  itemId: string
  name: string
  sku: string | null
  kind: ItemKind
  unitName: string
  quantity: number
  minStock: number | null
  /** Costo promedio ponderado; null = sin costo verificable. */
  avgCost: number | null
  /** Valor al costo; null = hay unidades con costo pendiente. */
  value: number | null
  costStatus: CostStatus
  salePrice: number | null
  counted: boolean
  state: StockState
  warehouses: { id: string; name: string; quantity: number; counted: boolean }[]
}

const num = (v: string | null) => (v === null ? null : Number(v))

export function stockState(counted: boolean, quantity: number, minStock: number | null): StockState {
  if (!counted) return 'sin_conteo'
  if (quantity <= 0) return 'agotado'
  if (minStock !== null && quantity <= minStock) return 'bajo_minimo'
  return 'disponible'
}

/**
 * Agrupa las filas por artículo (todas las bodegas o una). El valor solo se suma cuando todo el
 * saldo tiene costo verificable; si no, queda pendiente (no se inventan costos).
 */
export function summarizeStock(rows: readonly StockRow[], warehouseId: string | null): ItemStock[] {
  const map = new Map<string, ItemStock>()
  for (const r of rows) {
    if (warehouseId && r.warehouseId !== warehouseId) continue
    const qty = Number(r.quantity)
    let s = map.get(r.itemId)
    if (!s) {
      s = {
        itemId: r.itemId,
        name: r.itemName,
        sku: r.sku,
        kind: r.kind,
        unitName: r.unitName,
        quantity: 0,
        minStock: num(r.minStock),
        avgCost: null,
        value: 0,
        costStatus: 'sin_existencia',
        salePrice: num(r.salePrice),
        counted: false,
        state: 'sin_conteo',
        warehouses: [],
      }
      map.set(r.itemId, s)
    }
    s.quantity += qty
    s.counted ||= r.counted
    s.warehouses.push({ id: r.warehouseId, name: r.warehouseName, quantity: qty, counted: r.counted })
    if (qty > 0) {
      if (r.costStatus === 'pendiente' || r.stockValue === null) s.value = null
      else if (s.value !== null) s.value += Number(r.stockValue)
    }
  }
  for (const s of map.values()) {
    s.quantity = Math.round(s.quantity * 1000) / 1000
    if (s.quantity <= 0) {
      s.costStatus = 'sin_existencia'
      s.value = s.counted ? 0 : null
      s.avgCost = null
    } else if (s.value === null) {
      s.costStatus = 'pendiente'
    } else {
      s.value = Math.round(s.value * 100) / 100
      s.costStatus = 'valorado'
      s.avgCost = Math.round((s.value / s.quantity) * 100) / 100
    }
    s.state = stockState(s.counted, s.quantity, s.minStock)
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const STATE_LABEL: Record<StockState, string> = {
  sin_conteo: 'Sin conteo',
  agotado: 'Agotado',
  bajo_minimo: 'Por reponer',
  disponible: 'Disponible',
}
