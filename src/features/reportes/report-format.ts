import type { ReactNode } from 'react'
import type { ExcelCellType, ExcelColumn } from '@/lib/export-excel'
import { formatCurrency, formatDateKey } from '@/lib/format'

/** Columna de reporte: se usa igual en pantalla, impresión y Excel. */
export interface ReportColumn<T> {
  header: string
  value: (row: T) => string | number | null
  type?: ExcelCellType
  /** Presentación en pantalla (por defecto, el valor formateado). */
  render?: (row: T) => ReactNode
  width?: number
  /** Fechas y números de documento: no se parten en la impresión. */
  nowrap?: boolean
}

export const formatQty = (v: string | number | null) =>
  v === null || v === '' ? '—' : Number(v).toLocaleString('es-NI', { maximumFractionDigits: 3 })

export function formatCell(type: ExcelCellType | undefined, v: string | number | null): ReactNode {
  if (v === null || v === '') return '—'
  if (type === 'money') return formatCurrency(v)
  if (type === 'number') return formatQty(v)
  return v
}

export const toExcelColumns = <T>(columns: ReportColumn<T>[]): ExcelColumn<T>[] =>
  columns.map((c) => ({ header: c.header, value: c.value, type: c.type, width: c.width }))

export function periodLabel(from: string, to: string): string {
  const f = (k: string) => formatDateKey(k, { day: 'numeric', month: 'short', year: 'numeric' })
  return from === to ? f(from) : `${f(from)} al ${f(to)}`
}
