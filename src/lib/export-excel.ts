/**
 * Exportación a Excel (.xlsx) en el navegador, sin servicios externos. La librería se carga solo
 * al exportar para no aumentar el tamaño inicial de la aplicación.
 */
export type ExcelCellType = 'text' | 'money' | 'number' | 'date'

export interface ExcelColumn<T> {
  header: string
  value: (row: T) => string | number | null
  type?: ExcelCellType
  width?: number
}

export interface ExcelSheet<T = unknown> {
  name: string
  /** Líneas de encabezado (título, período, filtros). */
  title?: string[]
  columns: ExcelColumn<T>[]
  rows: readonly T[]
  /** Fila de totales opcional (mismo orden de columnas). */
  totals?: (string | number | null)[]
}

const toNumber = (v: string | number | null): number | null => {
  if (v === null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/** Construye el libro (separado de la descarga para poder probarlo). */
export async function buildWorkbook(sheets: ExcelSheet<never>[]) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Podo Life Gestión'
  workbook.created = new Date()
  for (const sheet of sheets) {
    const ws = workbook.addWorksheet(sheet.name.slice(0, 31))
    for (const line of sheet.title ?? []) ws.addRow([line])
    if (sheet.title?.length) {
      ws.getRow(1).font = { bold: true, size: 13 }
      ws.addRow([])
    }
    const header = ws.addRow(sheet.columns.map((c) => c.header))
    header.font = { bold: true }
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F2F2' } }
    for (const row of sheet.rows) {
      ws.addRow(
        sheet.columns.map((c) => {
          const v = c.value(row as never)
          return c.type === 'money' || c.type === 'number' ? toNumber(v) : v
        }),
      )
    }
    if (sheet.totals) {
      const totals = ws.addRow(
        sheet.totals.map((v, i) => {
          const type = sheet.columns[i]?.type
          return type === 'money' || type === 'number' ? toNumber(v) : v
        }),
      )
      totals.font = { bold: true }
    }
    sheet.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1)
      col.width = c.width ?? Math.max(12, Math.min(40, c.header.length + 4))
      if (c.type === 'money') col.numFmt = '"C$" #,##0.00'
      if (c.type === 'number') col.numFmt = '#,##0.###'
    })
  }
  return workbook
}

export async function downloadExcel(fileName: string, sheets: ExcelSheet<never>[]): Promise<void> {
  const workbook = await buildWorkbook(sheets)
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Ayuda de tipado: declara una hoja con filas de tipo T. */
export const sheet = <T>(s: ExcelSheet<T>): ExcelSheet<never> => s as unknown as ExcelSheet<never>
