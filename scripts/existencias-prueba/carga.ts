/**
 * Existencias FICTICIAS para poder probar ventas e inventario antes del primer conteo real.
 *
 * - Solo productos e insumos activos que no tienen ningún movimiento, en el almacén central.
 * - Cantidades de 1 a 10, sin costos ni precios. No crea catálogos, sucursales, personas ni ventas.
 * - Un documento por artículo, con referencia «PRUEBA-EXISTENCIAS»; repetir no duplica nada.
 * - «Retirar» solo saca lo cargado de los artículos que no tuvieron otro movimiento; los demás
 *   se informan para corregirlos con un conteo físico. Los movimientos nunca se borran.
 */
import { createHash } from 'node:crypto'
import type { DataGateway } from '@/data/gateway'
import { clinicDateKey } from '@/lib/format'
import type { MovementRow, Warehouse } from '@/types/domain'

export const PRUEBA = {
  load: 'PRUEBA-EXISTENCIAS',
  undo: 'PRUEBA-RETIRO',
  note: 'PRUEBA: existencia ficticia, no es un conteo real',
  reason: 'Retiro de existencias ficticias de prueba',
} as const

export interface ManifestRow {
  itemId: string
  warehouseId: string
  quantity: number
  documentNumber: string
  movementId: number
}

/** Identificador estable por operación: un reintento devuelve el mismo documento. */
export function testId(key: string): string {
  const h = createHash('sha256').update(`podolife-prueba:${key}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** Entre 1 y 10 unidades, repartidas según el artículo (siempre la misma para el mismo artículo). */
export function testQuantity(itemId: string): number {
  return (createHash('sha256').update(`cantidad:${itemId}`).digest().readUInt32BE(0) % 10) + 1
}

/** El almacén central: el único de uso general activo, o el único activo. Nunca se crea uno. */
export async function centralWarehouse(g: DataGateway): Promise<Warehouse> {
  const active = (await g.warehouses.list()).filter((w) => w.isActive)
  const general = active.filter((w) => w.purpose === 'general')
  const found = general.length === 1 ? general[0] : active.length === 1 ? active[0] : undefined
  if (!found)
    throw new Error(
      `No se puede identificar el almacén central (activos: ${active.length}, de uso general: ${general.length}).`,
    )
  return found
}

async function eligible(g: DataGateway) {
  const counted = new Set((await g.commerce.stock()).filter((s) => s.counted).map((s) => s.itemId))
  return (await g.catalog.items()).filter(
    (i) => i.isActive && (i.kind === 'producto' || i.kind === 'suministro') && !counted.has(i.id),
  )
}

const movements = (g: DataGateway, warehouseId: string): Promise<MovementRow[]> =>
  g.commerce.movements({ from: '2000-01-01', to: clinicDateKey(), warehouseId })

/** Relación exacta de lo cargado, reconstruida desde el historial de la base. */
export async function manifest(g: DataGateway): Promise<ManifestRow[]> {
  const warehouse = await centralWarehouse(g)
  return (await movements(g, warehouse.id))
    .filter((m) => m.reference === PRUEBA.load)
    .map((m) => ({
      itemId: m.itemId,
      warehouseId: m.warehouseId,
      quantity: Number(m.quantityIn),
      documentNumber: m.documentNumber,
      movementId: m.id,
    }))
}

/** Vista previa (solo cantidades: los registros del proceso son públicos). */
export async function preview(g: DataGateway) {
  await centralWarehouse(g)
  const list = await eligible(g)
  return {
    products: list.filter((i) => i.kind === 'producto').length,
    supplies: list.filter((i) => i.kind === 'suministro').length,
    units: list.reduce((a, i) => a + testQuantity(i.id), 0),
    alreadyLoaded: (await manifest(g)).length,
  }
}

export async function apply(g: DataGateway) {
  const warehouse = await centralWarehouse(g)
  const list = await eligible(g)
  let loaded = 0
  let skippedByLot = 0
  for (const item of list) {
    try {
      await g.commerce.postInventory({
        requestId: testId(`${warehouse.id}:${item.id}`),
        kind: 'entrada',
        warehouseId: warehouse.id,
        reference: PRUEBA.load,
        notes: PRUEBA.note,
        lines: [{ itemId: item.id, quantity: testQuantity(item.id) }],
      })
      loaded++
    } catch (e) {
      // Un artículo por lote exige un lote y vencimiento reales: no se inventan.
      if (!(e instanceof Error && e.message.includes('se controla por lote'))) throw e
      skippedByLot++
    }
  }
  return { loaded, skippedByLot, total: (await manifest(g)).length }
}

export async function undo(g: DataGateway) {
  const warehouse = await centralWarehouse(g)
  const rows = await movements(g, warehouse.id)
  let removed = 0
  let alreadyRemoved = 0
  const needCount: string[] = []
  for (const load of rows.filter((m) => m.reference === PRUEBA.load)) {
    const others = rows.filter((m) => m.itemId === load.itemId && m.id !== load.id)
    if (others.some((m) => m.reference === PRUEBA.undo)) {
      alreadyRemoved++
      continue
    }
    // Hubo ventas, consumos, compras o ajustes: restar a ciegas podría quitar existencias reales.
    if (others.length > 0) {
      needCount.push(load.itemId)
      continue
    }
    await g.commerce.postInventory({
      requestId: testId(`retiro:${warehouse.id}:${load.itemId}`),
      kind: 'salida',
      warehouseId: warehouse.id,
      reason: PRUEBA.reason,
      reference: PRUEBA.undo,
      notes: PRUEBA.note,
      lines: [{ itemId: load.itemId, quantity: Number(load.quantityIn) }],
    })
    removed++
  }
  return { removed, alreadyRemoved, needPhysicalCount: needCount.length, itemIdsToCount: needCount }
}
