import { cn } from '@/lib/cn'
import { formatCell, type ReportColumn } from './report-format'

/** Tabla de reporte con fila de totales opcional; legible en pantalla e impresión. */
export function ReportTable<T>({
  caption,
  columns,
  rows,
  totals,
  getKey,
  empty = 'Sin datos en el período.',
}: {
  caption: string
  columns: ReportColumn<T>[]
  rows: readonly T[]
  totals?: (string | number | null)[]
  getKey: (row: T, index: number) => string
  empty?: string
}) {
  const align = (c: ReportColumn<T>) =>
    cn(
      (c.type === 'money' || c.type === 'number') && 'num text-right tabular-nums',
      c.nowrap && 'print:whitespace-nowrap',
    )
  return (
    <section className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-ink-900 print:mb-1 print:text-teal-800">{caption}</h3>
      {rows.length === 0 ? (
        <p className="rounded-lg bg-ink-50 px-3 py-4 text-center text-sm text-ink-500 print:border print:border-dashed print:border-ink-300 print:bg-transparent print:py-2">
          {empty}
        </p>
      ) : (
        <div
          className="overflow-x-auto rounded-xl border border-line print:overflow-visible print:rounded-none print:border-0"
          tabIndex={0}
          role="region"
          aria-label={caption}
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-ink-50/70 text-left text-xs font-semibold text-ink-500 uppercase print:border-b-2 print:border-ink-900 print:bg-transparent print:text-[0.6875rem] print:text-ink-700">
                {columns.map((c) => (
                  <th
                    key={c.header}
                    scope="col"
                    className={cn('px-3 py-2 font-semibold print:px-1.5 print:py-1', align(c))}
                  >
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={getKey(row, i)} className="border-b border-line last:border-0 print:border-ink-200">
                  {columns.map((c) => (
                    <td
                      key={c.header}
                      className={cn('px-3 py-2 text-ink-800 print:px-1.5 print:py-1 print:text-xs', align(c))}
                    >
                      {c.render ? c.render(row) : formatCell(c.type, c.value(row))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot>
                <tr className="border-t-2 border-line bg-ink-50/70 font-semibold print:border-ink-900 print:bg-transparent">
                  {columns.map((c, i) => (
                    <td
                      key={c.header}
                      className={cn('px-3 py-2 text-ink-900 print:px-1.5 print:py-1 print:text-xs', align(c))}
                    >
                      {totals[i] === null || totals[i] === undefined ? '' : formatCell(c.type, totals[i]!)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  )
}
