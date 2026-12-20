import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  /** Clases para la celda (alineación, ancho). */
  className?: string
  /** Ocultar en la vista de tarjetas (móvil). */
  hideOnCard?: boolean
  /** Columna principal: encabeza la tarjeta en móvil. */
  primary?: boolean
}

/**
 * Tabla legible en escritorio/tablet que se transforma en tarjetas en teléfonos.
 */
export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  caption,
  actions,
}: {
  rows: readonly T[]
  columns: readonly Column<T>[]
  getRowKey: (row: T) => string
  caption: string
  actions?: (row: T) => ReactNode
}) {
  const primary = columns.find((c) => c.primary) ?? columns[0]
  return (
    <>
      <div className="relative hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label={caption}>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line bg-ink-50/70 text-left text-xs font-semibold tracking-wide text-ink-500 uppercase">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn('px-5 py-2.5 font-semibold', c.className)}>
                  {c.header}
                </th>
              ))}
              {actions && (
                <th scope="col" className="px-5 py-2.5 text-right">
                  <span className="sr-only">Acciones</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={getRowKey(row)} className="border-b border-line last:border-0 hover:bg-ink-50/50">
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-5 py-3 align-middle text-ink-800', c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
                {actions && <td className="px-5 py-2 text-right whitespace-nowrap">{actions(row)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={getRowKey(row)} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 font-medium text-ink-900">{primary?.cell(row)}</div>
              {actions && <div className="flex shrink-0 gap-1">{actions(row)}</div>}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {columns
                .filter((c) => c !== primary && !c.hideOnCard)
                .map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-xs text-ink-500">{c.header}</dt>
                    <dd className="truncate text-ink-800">{c.cell(row)}</dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}
