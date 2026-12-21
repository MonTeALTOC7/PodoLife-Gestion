import { formatCurrency, formatDateTime } from '@/lib/format'
import type { ClinicSettings, Sale } from '@/types/domain'

const qty = (q: string) => Number(q).toLocaleString('es-NI', { maximumFractionDigits: 3 })

/**
 * Comprobante interno de venta (no es factura fiscal). Se usa igual en pantalla y al imprimir o
 * guardar como PDF.
 */
export function Receipt({ sale, settings }: { sale: Sale; settings: ClinicSettings | undefined }) {
  const client = sale.patientName ?? sale.customerName ?? 'Cliente ocasional'
  const change = Number(sale.changeTotal)
  return (
    <article className="mx-auto w-full max-w-md text-sm text-ink-900" aria-label={`Comprobante ${sale.number}`}>
      <header className="border-b border-dashed border-ink-300 pb-3 text-center">
        <p className="font-display text-lg font-bold">{settings?.tradeName ?? 'Podo Life'}</p>
        {settings?.legalName && <p className="text-xs">{settings.legalName}</p>}
        {settings?.taxId && <p className="text-xs">RUC {settings.taxId}</p>}
        {settings?.address && <p className="text-xs">{settings.address}</p>}
        {settings?.phone && <p className="text-xs">Tel. {settings.phone}</p>}
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-b border-dashed border-ink-300 py-3 text-xs">
        <dt className="text-ink-500">Comprobante</dt>
        <dd className="font-semibold">{sale.number}</dd>
        <dt className="text-ink-500">Fecha</dt>
        <dd>{formatDateTime(sale.soldAt)}</dd>
        <dt className="text-ink-500">Cliente</dt>
        <dd>{client}</dd>
        <dt className="text-ink-500">Sucursal</dt>
        <dd>{sale.branchName}</dd>
      </dl>

      {sale.status === 'anulada' && (
        <p className="mt-3 rounded-lg border-2 border-rose-700 px-3 py-2 text-center font-bold text-rose-700">
          ANULADA — {sale.voidReason}
        </p>
      )}

      <table className="mt-2 w-full text-xs">
        <thead>
          <tr className="border-b border-ink-200 text-left text-ink-500">
            <th className="py-1 font-medium">Descripción</th>
            <th className="num py-1 text-right font-medium">Cant.</th>
            <th className="num py-1 text-right font-medium">Importe</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l) => (
            <tr key={l.lineNo} className="border-b border-ink-100 align-top">
              <td className="py-1.5">
                <span className="block font-medium">{l.description}</span>
                <span className="block text-ink-500">
                  {formatCurrency(l.unitPrice)} c/u
                  {l.kind === 'servicio' && l.staffName ? ` · ${l.staffName}` : ''}
                </span>
                {Number(l.discount) > 0 && (
                  <span className="block text-ink-500">Descuento −{formatCurrency(l.discount)}</span>
                )}
              </td>
              <td className="num py-1.5 text-right tabular-nums">{qty(l.quantity)}</td>
              <td className="num py-1.5 text-right tabular-nums">{formatCurrency(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-0.5 text-sm tabular-nums">
        <dt>Subtotal</dt>
        <dd className="text-right">{formatCurrency(sale.subtotal)}</dd>
        {Number(sale.discountTotal) > 0 && (
          <>
            <dt>Descuento</dt>
            <dd className="text-right">−{formatCurrency(sale.discountTotal)}</dd>
          </>
        )}
        <dt className="text-base font-bold">Total</dt>
        <dd className="text-right text-base font-bold">{formatCurrency(sale.total)}</dd>
      </dl>

      <div className="mt-2 border-t border-dashed border-ink-300 pt-2 text-xs">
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

      <footer className="mt-4 text-center text-xs text-ink-500">
        {settings?.receiptFooter && <p>{settings.receiptFooter}</p>}
        <p>Comprobante interno · no válido como factura fiscal</p>
      </footer>
    </article>
  )
}
