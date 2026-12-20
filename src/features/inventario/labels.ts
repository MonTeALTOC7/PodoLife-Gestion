import type { InventoryDocumentKind, InventorySubtype } from '@/types/domain'

const KIND: Record<InventoryDocumentKind, string> = {
  apertura: 'Existencia inicial',
  entrada: 'Entrada',
  consumo: 'Uso en atención',
  salida: 'Salida',
  ajuste: 'Ajuste',
  merma: 'Merma',
  devolucion_proveedor: 'Devolución a proveedor',
  transferencia: 'Transferencia',
  venta: 'Venta',
  anulacion_venta: 'Anulación de venta',
}

const SUBTYPE: Record<InventorySubtype, string> = {
  danado: 'Dañado',
  vencido: 'Vencido',
  perdido: 'Perdido',
  conteo: 'Ajuste por conteo',
  correccion: 'Corrección',
}

/** Nombre del movimiento para la persona usuaria. */
export function movementLabel(kind: InventoryDocumentKind, subtype: InventorySubtype | null): string {
  if (kind === 'merma' && subtype) return `Merma: ${SUBTYPE[subtype].toLowerCase()}`
  if (kind === 'ajuste' && subtype) return SUBTYPE[subtype]
  return KIND[kind]
}
