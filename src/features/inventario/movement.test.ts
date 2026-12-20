import { describe, expect, it } from 'vitest'
import type { Warehouse } from '@/types/domain'
import { buildInventoryInput, fitsWarehouse, movementProblems, type MovementForm } from './movement'
import { stockState, summarizeStock } from './stock'

const form = (over: Partial<MovementForm>): MovementForm => ({
  mode: 'entrada',
  entryType: 'compra',
  exitReason: 'danado',
  warehouseId: 'w1',
  targetWarehouseId: '',
  reason: '',
  reference: '',
  lines: [{ itemId: 'i1', quantity: '5', unitCost: '' }],
  ...over,
})

describe('formularios sencillos de inventario', () => {
  it('la existencia inicial se registra como apertura y el costo es opcional', () => {
    expect(buildInventoryInput(form({ entryType: 'inicial' }))).toMatchObject({
      kind: 'apertura',
      lines: [{ itemId: 'i1', quantity: 5, unitCost: null }],
    })
    expect(
      buildInventoryInput(form({ lines: [{ itemId: 'i1', quantity: '3', unitCost: '40.5' }], reference: 'F-1' })),
    ).toMatchObject({ kind: 'entrada', reference: 'F-1', lines: [{ quantity: 3, unitCost: 40.5 }] })
  })

  it('cada motivo de salida corresponde al tipo de documento del servidor', () => {
    const kinds = (['consumo', 'danado', 'vencido', 'perdido', 'devolucion', 'otro'] as const).map((exitReason) => {
      const d = buildInventoryInput(form({ mode: 'salida', exitReason, reason: 'x' }))
      return [d.kind, d.subtype ?? null]
    })
    expect(kinds).toEqual([
      ['consumo', null],
      ['merma', 'danado'],
      ['merma', 'vencido'],
      ['merma', 'perdido'],
      ['devolucion_proveedor', null],
      ['salida', null],
    ])
  })

  it('el ajuste envía la existencia contada y la transferencia el destino', () => {
    expect(
      buildInventoryInput(
        form({ mode: 'ajuste', reason: 'Conteo', lines: [{ itemId: 'i1', quantity: '0', unitCost: '' }] }),
      ),
    ).toMatchObject({ kind: 'ajuste', subtype: 'conteo', lines: [{ itemId: 'i1', counted: 0 }] })
    expect(buildInventoryInput(form({ mode: 'transferir', targetWarehouseId: 'w2' }))).toMatchObject({
      kind: 'transferencia',
      targetWarehouseId: 'w2',
    })
  })

  it('valida cantidades, motivo, destino y artículos repetidos', () => {
    expect(movementProblems(form({}))).toEqual([])
    expect(movementProblems(form({ lines: [{ itemId: 'i1', quantity: '0', unitCost: '' }] }))).toContain(
      'Escriba una cantidad mayor que cero.',
    )
    expect(movementProblems(form({ mode: 'salida' }))).toContain('Escriba el motivo (mínimo 3 letras).')
    expect(movementProblems(form({ mode: 'salida', exitReason: 'consumo' }))).toEqual([])
    expect(movementProblems(form({ mode: 'transferir', targetWarehouseId: 'w1' }))).toContain(
      'El destino debe ser otro almacén.',
    )
    expect(
      movementProblems(
        form({
          lines: [
            { itemId: 'i1', quantity: '1', unitCost: '' },
            { itemId: 'i1', quantity: '2', unitCost: '' },
          ],
        }),
      ),
    ).toContain('Hay artículos repetidos.')
    expect(
      movementProblems(
        form({ mode: 'ajuste', reason: 'Conteo', lines: [{ itemId: 'i1', quantity: '0', unitCost: '' }] }),
      ),
    ).toEqual([])
  })

  it('cada almacén admite solo el tipo de artículo que le corresponde', () => {
    const wh = (purpose: Warehouse['purpose']) => ({ purpose }) as Warehouse
    expect(fitsWarehouse('producto', wh('venta'))).toBe(true)
    expect(fitsWarehouse('suministro', wh('venta'))).toBe(false)
    expect(fitsWarehouse('producto', wh('clinico'))).toBe(false)
    expect(fitsWarehouse('suministro', wh('general'))).toBe(true)
  })
})

describe('resumen de existencias', () => {
  const row = (over: object) => ({
    itemId: 'i1',
    itemName: 'Crema',
    sku: null,
    kind: 'producto' as const,
    unitName: 'unidad',
    warehouseId: 'w1',
    warehouseName: 'Venta',
    branchId: 'b1',
    branchName: 'Central',
    quantity: '0',
    minStock: '2',
    avgUnitCost: null,
    costStatus: 'sin_existencia' as const,
    stockValue: null,
    salePrice: '75',
    counted: false,
    nearestExpiry: null,
    ...over,
  })

  it('distingue sin conteo, agotado, por reponer y disponible', () => {
    expect(stockState(false, 0, 2)).toBe('sin_conteo')
    expect(stockState(true, 0, 2)).toBe('agotado')
    expect(stockState(true, 2, 2)).toBe('bajo_minimo')
    expect(stockState(true, 3, 2)).toBe('disponible')
    expect(stockState(true, 3, null)).toBe('disponible')
  })

  it('suma el valor solo si todo el saldo tiene costo verificable', () => {
    const valued = summarizeStock(
      [
        row({ quantity: '10', counted: true, costStatus: 'valorado', stockValue: '400', avgUnitCost: '40' }),
        row({
          warehouseId: 'w2',
          quantity: '5',
          counted: true,
          costStatus: 'valorado',
          stockValue: '250',
          avgUnitCost: '50',
        }),
      ],
      null,
    )[0]!
    expect(valued).toMatchObject({
      quantity: 15,
      value: 650,
      avgCost: 43.33,
      costStatus: 'valorado',
      state: 'disponible',
    })
    const pending = summarizeStock(
      [
        row({ quantity: '10', counted: true, costStatus: 'valorado', stockValue: '400' }),
        row({ warehouseId: 'w2', quantity: '1', counted: true, costStatus: 'pendiente', stockValue: null }),
      ],
      null,
    )[0]!
    expect(pending).toMatchObject({ quantity: 11, value: null, avgCost: null, costStatus: 'pendiente' })
    expect(summarizeStock([row({}), row({ warehouseId: 'w2', quantity: '3', counted: true })], 'w1')[0]).toMatchObject({
      quantity: 0,
      state: 'sin_conteo',
    })
  })
})
