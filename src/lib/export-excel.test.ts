// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildWorkbook, sheet } from './export-excel'

describe('exportación a Excel', () => {
  it('escribe títulos, encabezados, montos numéricos con formato C$ y totales', async () => {
    const rows = [
      { name: 'Quiropodia', qty: '2', net: '1200.50' },
      { name: 'Crema', qty: '1.5', net: null },
    ]
    const wb = await buildWorkbook([
      sheet({
        name: 'Ventas por servicio y producto (muy largo)',
        title: ['Reporte de ventas', 'Período: hoy'],
        columns: [
          { header: 'Concepto', value: (r: (typeof rows)[number]) => r.name },
          { header: 'Cantidad', value: (r) => r.qty, type: 'number' },
          { header: 'Neto', value: (r) => r.net, type: 'money' },
        ],
        rows,
        totals: ['Total', 3.5, 1200.5],
      }),
    ])
    const ws = wb.worksheets[0]!
    expect(ws.name.length).toBeLessThanOrEqual(31)
    expect(ws.getCell('A1').value).toBe('Reporte de ventas')
    expect(ws.getRow(4).values).toEqual([undefined, 'Concepto', 'Cantidad', 'Neto'])
    expect(ws.getCell('C5').value).toBe(1200.5)
    expect(ws.getCell('C6').value).toBeNull()
    expect(ws.getColumn(3).numFmt).toContain('C$')
    expect(ws.getRow(7).values).toEqual([undefined, 'Total', 3.5, 1200.5])
    const buffer = await wb.xlsx.writeBuffer()
    expect(buffer.byteLength).toBeGreaterThan(1000)
  })
})
