import ExcelJS from 'exceljs'
import type { SheetMatrix } from './sections.ts'
import type { Cell } from './text.ts'

/**
 * Lee un libro .xlsx como matrices de valores simples:
 * - fórmulas → resultado (y la fórmula original en `formulas`, incluidas las compartidas);
 * - celdas con formato de porcentaje → texto «20%», para no confundirlas con importes;
 * - celdas combinadas → valor de la celda principal; las copias se marcan en `merged` para no
 *   contarlas como rótulos ni como evidencia repetida.
 */
export async function readWorkbook(path: string): Promise<SheetMatrix[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(path)
  return workbook.worksheets.map((ws) => {
    const rows: Cell[][] = []
    const formulas: (string | undefined)[][] = []
    const merged: boolean[][] = []
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values: Cell[] = []
      const rowFormulas: (string | undefined)[] = []
      const rowMerged: boolean[] = []
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const copy = cell.isMerged && cell.master !== cell
        const source = copy ? cell.master : cell
        if (copy) rowMerged[col - 1] = true
        let value = simplify(source.value)
        if (typeof value === 'number' && /%/.test(source.numFmt ?? '')) value = `${round(value * 100)}%`
        values[col - 1] = value
        if (!copy && cell.type === ExcelJS.ValueType.Formula && cell.formula) rowFormulas[col - 1] = cell.formula
      })
      rows[rowNumber - 1] = values
      formulas[rowNumber - 1] = rowFormulas
      merged[rowNumber - 1] = rowMerged
    })
    return {
      name: ws.name,
      rows: Array.from(rows, (r) => r ?? []),
      formulas: Array.from(formulas, (r) => r ?? []),
      merged: Array.from(merged, (r) => r ?? []),
    }
  })
}

const round = (n: number) => Math.round(n * 10000) / 10000

function simplify(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (value instanceof Date) return value
  if (typeof value === 'object') {
    if ('error' in value) return null
    if ('result' in value) return simplify(value.result as ExcelJS.CellValue)
    if ('sharedFormula' in value) return null
    if ('richText' in value) return value.richText.map((t) => t.text).join('')
    if ('text' in value) return String(value.text)
  }
  return null
}
