import ExcelJS from 'exceljs'
import type { Cell, SheetMatrix } from './extract.ts'

/** Lee un libro .xlsx como matrices de valores simples (fórmulas → resultado). */
export async function readWorkbook(path: string): Promise<SheetMatrix[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(path)
  return workbook.worksheets.map((ws) => {
    const rows: Cell[][] = []
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values: Cell[] = []
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        values[col - 1] = simplify(cell.value)
      })
      rows[rowNumber - 1] = values
    })
    return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) }
  })
}

function simplify(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (value instanceof Date) return value
  if (typeof value === 'object') {
    if ('result' in value) return simplify(value.result as ExcelJS.CellValue)
    if ('richText' in value) return value.richText.map((t) => t.text).join('')
    if ('text' in value) return String(value.text)
  }
  return null
}
