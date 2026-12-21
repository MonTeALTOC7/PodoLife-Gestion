import { Receipt as ReceiptIcon } from 'lucide-react'
import { useState } from 'react'
import { PeriodPicker } from '@/components/PeriodPicker'
import { initialPeriod, type PeriodValue } from '@/lib/period'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { SearchInput } from '@/components/ui/SearchInput'
import { useSales } from '@/data/queries'
import { formatCurrency, formatDateTime } from '@/lib/format'
import type { SaleSummary } from '@/types/domain'

/** Ventas realizadas: período, búsqueda por número o cliente y acceso al comprobante. */
export function SalesHistory({ onOpen }: { onOpen: (id: string) => void }) {
  const [period, setPeriod] = useState<PeriodValue>(() => initialPeriod('hoy'))
  const [text, setText] = useState('')
  const query = useSales({ from: period.from, to: period.to, text: text.trim() || undefined, status: 'todas' })

  const confirmed = (query.data ?? []).filter((s) => s.status === 'confirmada')
  const total = confirmed.reduce((a, s) => a + Number(s.total), 0)

  return (
    <Card>
      <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
        <PeriodPicker value={period} onChange={setPeriod} />
        <SearchInput
          className="lg:w-72"
          label="Buscar venta"
          placeholder="N.º de venta o cliente…"
          value={text}
          onChange={setText}
        />
      </div>
      <QueryState query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              compact
              icon={<ReceiptIcon className="size-5" />}
              title="No hay ventas en este período"
              description="Las ventas aparecen aquí apenas se cobran."
            />
          ) : (
            <>
              <DataTable<SaleSummary>
                rows={rows}
                caption="Ventas realizadas"
                getRowKey={(r) => r.id}
                columns={[
                  {
                    key: 'number',
                    header: 'Venta',
                    primary: true,
                    cell: (r) => (
                      <button
                        type="button"
                        className="font-semibold text-teal-800 hover:underline"
                        onClick={() => onOpen(r.id)}
                      >
                        {r.number}
                      </button>
                    ),
                  },
                  { key: 'date', header: 'Fecha', cell: (r) => formatDateTime(r.soldAt) },
                  {
                    key: 'client',
                    header: 'Cliente',
                    cell: (r) => r.patientName ?? r.customerName ?? <span className="text-ink-500">Ocasional</span>,
                  },
                  {
                    key: 'status',
                    header: 'Estado',
                    cell: (r) =>
                      r.status === 'anulada' ? (
                        <Badge tone="danger">Anulada</Badge>
                      ) : (
                        <Badge tone="success">Pagada</Badge>
                      ),
                  },
                  {
                    key: 'total',
                    header: 'Total',
                    className: 'text-right tabular-nums',
                    cell: (r) => (
                      <span className={r.status === 'anulada' ? 'text-ink-500 line-through' : 'font-medium'}>
                        {formatCurrency(r.total)}
                      </span>
                    ),
                  },
                ]}
              />
              <p className="flex flex-wrap justify-between gap-2 border-t border-line px-5 py-3 text-sm text-ink-600">
                <span>
                  {confirmed.length} {confirmed.length === 1 ? 'venta pagada' : 'ventas pagadas'}
                  {rows.length > confirmed.length ? ` · ${rows.length - confirmed.length} anuladas` : ''}
                </span>
                <span className="font-semibold text-ink-900 tabular-nums">Total {formatCurrency(total)}</span>
              </p>
            </>
          )
        }
      </QueryState>
    </Card>
  )
}
