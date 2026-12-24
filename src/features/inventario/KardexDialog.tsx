import { Printer } from 'lucide-react'
import { useState } from 'react'
import { PeriodPicker } from '@/components/PeriodPicker'
import { initialPeriod, type PeriodValue } from '@/lib/period'
import { PrintDocument } from '@/components/print/PrintDocument'
import { usePrint } from '@/components/print/print-context'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { useKardex } from '@/data/queries'
import { formatCurrency, formatDateKey, formatDateTime } from '@/lib/format'
import type { Kardex } from '@/types/domain'
import { movementLabel } from './labels'
import type { ItemStock } from './stock'
import { useSite } from '@/features/site'

const qty = (v: string | number) => Number(v).toLocaleString('es-NI', { maximumFractionDigits: 3 })

function KardexTable({ data }: { data: Kardex }) {
  const { multiWarehouse } = useSite()
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b-2 border-line text-left text-xs text-ink-500 uppercase print:border-ink-900 print:text-ink-700">
          <th className="py-2 pr-2 font-semibold">Fecha</th>
          <th className="py-2 pr-2 font-semibold">Movimiento</th>
          <th className="num py-2 pr-2 text-right font-semibold">Entra</th>
          <th className="num py-2 pr-2 text-right font-semibold">Sale</th>
          <th className="num py-2 pr-2 text-right font-semibold">Costo u.</th>
          <th className="num py-2 text-right font-semibold">Saldo</th>
        </tr>
      </thead>
      <tbody>
        <tr className="border-b border-line bg-ink-50/60">
          <td className="py-2 pr-2" colSpan={5}>
            Saldo inicial del período
          </td>
          <td className="num py-2 text-right font-semibold tabular-nums">{qty(data.opening)}</td>
        </tr>
        {data.rows.map((r) => {
          const n = Number(r.quantity)
          return (
            <tr key={r.id} className="border-b border-line align-top">
              <td className="py-2 pr-2 whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
              <td className="py-2 pr-2">
                <span className="font-medium">{movementLabel(r.kind, r.subtype)}</span>
                <span className="block text-xs text-ink-500">
                  {r.documentNumber}
                  {r.saleNumber ? ` · Venta ${r.saleNumber}` : ''}
                  {r.reason ? ` · ${r.reason}` : ''}
                  {r.reference ? ` · Ref. ${r.reference}` : ''}
                  {multiWarehouse ? ` · ${r.warehouseName}` : ''}
                </span>
              </td>
              <td className="num py-2 pr-2 text-right tabular-nums">{n > 0 ? qty(n) : ''}</td>
              <td className="num py-2 pr-2 text-right tabular-nums">{n < 0 ? qty(-n) : ''}</td>
              <td className="num py-2 pr-2 text-right tabular-nums">
                {r.unitCost === null ? <span className="text-ink-500">Pendiente</span> : formatCurrency(r.unitCost)}
              </td>
              <td className="num py-2 text-right font-medium tabular-nums">{qty(r.balance)}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-ink-300 font-semibold print:border-ink-900">
          <td className="py-2 pr-2" colSpan={2}>
            Totales del período
          </td>
          <td className="num py-2 pr-2 text-right tabular-nums">{qty(data.entries)}</td>
          <td className="num py-2 pr-2 text-right tabular-nums">{qty(data.exits)}</td>
          <td />
          <td className="num py-2 text-right tabular-nums">{qty(data.closing)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/** Kárdex del artículo: cada entrada y salida con su saldo, por período. */
export function KardexDialog({ item, onClose }: { item: ItemStock | null; onClose: () => void }) {
  const [period, setPeriod] = useState<PeriodValue>(() => initialPeriod('mes'))
  const query = useKardex({ itemId: item?.itemId ?? null, from: period.from, to: period.to })
  const { print } = usePrint()
  const range = `${formatDateKey(period.from, { dateStyle: 'medium' })} – ${formatDateKey(period.to, { dateStyle: 'medium' })}`

  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      size="xl"
      title={item ? `Kárdex · ${item.name}` : 'Kárdex'}
      description="Historial de entradas y salidas con el saldo después de cada movimiento."
      footer={
        <Button
          variant="secondary"
          icon={<Printer className="size-4" />}
          disabled={!query.data}
          onClick={() =>
            query.data &&
            item &&
            print(
              <PrintDocument
                title="Kárdex de inventario"
                period={range}
                meta={[
                  { label: 'Artículo', value: item.name },
                  { label: 'Saldo final', value: qty(query.data.closing) },
                ]}
              >
                <KardexTable data={query.data} />
              </PrintDocument>,
              `Kárdex ${item.name}`,
            )
          }
        >
          Imprimir o PDF
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <PeriodPicker value={period} onChange={setPeriod} />
        <QueryState query={query}>
          {(data) =>
            data.rows.length === 0 && Number(data.opening) === 0 ? (
              <EmptyState compact title="Sin movimientos en el período" description="Pruebe con otro período." />
            ) : (
              <div className="overflow-x-auto">
                <KardexTable data={data} />
              </div>
            )
          }
        </QueryState>
      </div>
    </Dialog>
  )
}
