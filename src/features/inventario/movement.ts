/**
 * Traducción de los formularios sencillos de inventario a documentos del servidor. La persona
 * elige «Entrada», «Salida», «Ajuste» o «Transferir»; el tipo técnico se deduce aquí.
 */
import type { InventoryDocumentInput, InventorySubtype, ItemKind, Warehouse } from '@/types/domain'

export type MovementMode = 'entrada' | 'salida' | 'ajuste' | 'transferir'
export type EntryType = 'inicial' | 'compra'
export type ExitReason = 'consumo' | 'danado' | 'vencido' | 'perdido' | 'devolucion' | 'otro'

export const EXIT_REASONS: readonly { value: ExitReason; label: string; only?: ItemKind; defaultText: string }[] = [
  { value: 'consumo', label: 'Uso en atención', only: 'suministro', defaultText: 'Uso en atención' },
  { value: 'danado', label: 'Dañado', defaultText: 'Dañado' },
  { value: 'vencido', label: 'Vencido', defaultText: 'Vencido' },
  { value: 'perdido', label: 'Perdido', defaultText: 'Perdido' },
  { value: 'devolucion', label: 'Devolución a proveedor', defaultText: 'Devolución a proveedor' },
  { value: 'otro', label: 'Otro motivo', defaultText: '' },
]

export interface MovementLine {
  itemId: string
  /** Texto escrito por la persona (cantidad o existencia contada). */
  quantity: string
  /** Costo unitario de compra (solo entradas, opcional). */
  unitCost: string
}

export interface MovementForm {
  mode: MovementMode
  entryType: EntryType
  exitReason: ExitReason
  warehouseId: string
  targetWarehouseId: string
  reason: string
  reference: string
  lines: MovementLine[]
}

const parseQty = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() && Number.isFinite(n) ? n : null
}

/** Errores del formulario (vacío = válido). */
export function movementProblems(form: MovementForm): string[] {
  const problems: string[] = []
  if (!form.warehouseId) problems.push('Elija el almacén.')
  if (form.mode === 'transferir') {
    if (!form.targetWarehouseId) problems.push('Elija el almacén de destino.')
    else if (form.targetWarehouseId === form.warehouseId) problems.push('El destino debe ser otro almacén.')
  }
  const lines = form.lines.filter((l) => l.itemId)
  if (lines.length === 0) problems.push('Elija al menos un artículo.')
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) problems.push('Hay artículos repetidos.')
  for (const l of lines) {
    const q = parseQty(l.quantity)
    if (form.mode === 'ajuste' ? q === null || q < 0 : q === null || q <= 0) {
      problems.push(
        form.mode === 'ajuste' ? 'Escriba la cantidad contada (0 o más).' : 'Escriba una cantidad mayor que cero.',
      )
      break
    }
  }
  if (form.mode === 'entrada') {
    for (const l of lines) {
      if (l.unitCost.trim() && !(Number(l.unitCost.replace(',', '.')) >= 0)) {
        problems.push('El costo debe ser un número mayor o igual a cero.')
        break
      }
    }
  }
  const needsReason = form.mode === 'ajuste' || (form.mode === 'salida' && form.exitReason !== 'consumo')
  if (needsReason && form.reason.trim().length < 3) problems.push('Escriba el motivo (mínimo 3 letras).')
  return [...new Set(problems)]
}

/** Documento a enviar al servidor (sin identificador de solicitud). */
export function buildInventoryInput(form: MovementForm): Omit<InventoryDocumentInput, 'requestId'> {
  const lines = form.lines.filter((l) => l.itemId)
  const qty = (l: MovementLine) => parseQty(l.quantity) ?? 0
  const base = {
    warehouseId: form.warehouseId,
    reference: form.reference.trim() || null,
    reason: form.reason.trim() || null,
  }
  switch (form.mode) {
    case 'entrada':
      return {
        ...base,
        kind: form.entryType === 'inicial' ? 'apertura' : 'entrada',
        reason: null,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          quantity: qty(l),
          unitCost: l.unitCost.trim() ? Number(l.unitCost.replace(',', '.')) : null,
        })),
      }
    case 'salida': {
      const subtype: Record<ExitReason, InventorySubtype | null> = {
        consumo: null,
        danado: 'danado',
        vencido: 'vencido',
        perdido: 'perdido',
        devolucion: null,
        otro: null,
      }
      const kind =
        form.exitReason === 'consumo'
          ? 'consumo'
          : form.exitReason === 'devolucion'
            ? 'devolucion_proveedor'
            : form.exitReason === 'otro'
              ? 'salida'
              : 'merma'
      return {
        ...base,
        kind,
        subtype: subtype[form.exitReason],
        lines: lines.map((l) => ({ itemId: l.itemId, quantity: qty(l) })),
      }
    }
    case 'ajuste':
      return {
        ...base,
        kind: 'ajuste',
        subtype: 'conteo',
        lines: lines.map((l) => ({ itemId: l.itemId, counted: qty(l) })),
      }
    case 'transferir':
      return {
        ...base,
        kind: 'transferencia',
        targetWarehouseId: form.targetWarehouseId,
        lines: lines.map((l) => ({ itemId: l.itemId, quantity: qty(l) })),
      }
  }
}

/** Artículos que admite un almacén (venta: productos; clínico: insumos; general: ambos). */
export function fitsWarehouse(kind: ItemKind, warehouse: Warehouse | undefined): boolean {
  if (!warehouse) return false
  if (warehouse.purpose === 'venta') return kind === 'producto'
  if (warehouse.purpose === 'clinico') return kind === 'suministro'
  return true
}
