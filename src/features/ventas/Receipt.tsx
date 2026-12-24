import { PrintDocument } from '@/components/print/PrintDocument'
import { formatCurrency, formatDateTime } from '@/lib/format'
import type { ClinicSettings, Sale } from '@/types/domain'
import { useSite } from '@/features/site'

const qty = (q: string) => Number(q).toLocaleString('es-NI', { maximumFractionDigits: 3 })

/**
 * Comprobante interno de venta (no es factura fiscal), compacto para entregar al paciente. Se usa
 * igual en pantalla y al imprimir o guardar como PDF.
 */
export function Receipt({ sale, settings }: { sale: Sale; settings: ClinicSettings | undefined }) {
  const client = sale.patientName ?? sale.customerName ?? 'Cliente ocasional'
  const change = Number(sale.changeTotal)
  const { multiBranch } = useSite()
  return (
    <PrintDocument
      variant="receipt"
      title="Comprobante de venta"
      number={sale.number}
      meta={[
        { label: 'Fecha', value: formatDateTime(sale.soldAt) },
        { label: 'Cliente', value: client },
        ...(multiBranch ? [{ label: 'Sucursal', value: sale.branchName }] : []),
      ]}
      status={sale.status === 'anulada' ? `ANULADA — ${sale.voidReason}` : undefined}
      footer={settings?.receiptFooter ? <p className="font-medium text-ink-700">{settings.receiptFooter}</p> : <span />}
    >
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b-2 border-ink-900 text-left text-[0.6875rem] tracking-wide text-ink-700 uppercase">
            <th className="py-1 font-semibold">Descripción</th>
            <th className="num py-1 text-right font-semibold">Cant.</th>
            <th className="num py-1 text-right font-semibold">Importe</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l) => (
            <tr key={l.lineNo} className="border-b border-ink-200 align-top">
              <td className="py-1 pr-2">
                <span className="block font-medium">{l.description}</span>
                <span className="block text-[0.6875rem] leading-tight text-ink-500">
                  {formatCurrency(l.unitPrice)} c/u
                  {l.kind === 'servicio' && l.staffName ? ` · ${l.staffName}` : ''}
                </span>
                {Number(l.discount) > 0 && (
                  <span className="block text-[0.6875rem] leading-tight text-ink-500">
                    Descuento −{formatCurrency(l.discount)}
                  </span>
                )}
              </td>
              <td className="num py-1 text-right tabular-nums">{qty(l.quantity)}</td>
              <td className="num py-1 text-right tabular-nums">{formatCurrency(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto grid w-full max-w-60 grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm tabular-nums">
        <dt className="text-ink-600">Subtotal</dt>
        <dd className="text-right">{formatCurrency(sale.subtotal)}</dd>
        {Number(sale.discountTotal) > 0 && (
          <>
            <dt className="text-ink-600">Descuento</dt>
            <dd className="text-right">−{formatCurrency(sale.discountTotal)}</dd>
          </>
        )}
        <dt className="mt-1 border-t-2 border-ink-900 pt-1 text-base font-bold">Total</dt>
        <dd className="mt-1 border-t-2 border-ink-900 pt-1 text-right font-display text-base font-bold">
          {formatCurrency(sale.total)}
        </dd>
      </dl>

      <div className="border-t border-dashed border-ink-300 pt-2 text-xs">
        <p className="mb-0.5 text-[0.6875rem] font-semibold tracking-wide text-ink-600 uppercase">Pago</p>
        {sale.payments.map((p) => (
          <p key={p.lineNo} className="flex justify-between gap-2 tabular-nums">
            <span>
              {p.methodName}
              {p.reference ? ` · Ref. ${p.reference}` : ''}
              {p.tendered ? ` · Recibido ${formatCurrency(p.tendered)}` : ''}
            </span>
            <span>{formatCurrency(p.amount)}</span>
          </p>
        ))}
        {change > 0 && (
          <p className="flex justify-between font-semibold tabular-nums">
            <span>Cambio</span>
            <span>{formatCurrency(change)}</span>
          </p>
        )}
      </div>
    </PrintDocument>
  )
}
