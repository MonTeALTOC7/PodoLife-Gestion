import { formatCurrency, formatDateTime } from '@/lib/format'
import type { ClinicSettings, Sale } from '@/types/domain'

/** El comprobante en texto, para enviarlo por las aplicaciones del propio dispositivo. */
export function receiptText(sale: Sale, settings: ClinicSettings | undefined): string {
  const change = Number(sale.changeTotal)
  return [
    settings?.tradeName ?? 'Podo Life Clínica Podológica',
    `Comprobante de venta ${sale.number}${sale.status === 'anulada' ? ' (ANULADA)' : ''}`,
    formatDateTime(sale.soldAt),
    `Cliente: ${sale.patientName ?? sale.customerName ?? 'Cliente ocasional'}`,
    '',
    ...sale.lines.map((l) => `${Number(l.quantity)} × ${l.description}: ${formatCurrency(l.lineTotal)}`),
    '',
    ...(Number(sale.discountTotal) > 0
      ? [`Subtotal: ${formatCurrency(sale.subtotal)}`, `Descuento: −${formatCurrency(sale.discountTotal)}`]
      : []),
    `TOTAL: ${formatCurrency(sale.total)}`,
    ...sale.payments.map((p) => `Pago con ${p.methodName}: ${formatCurrency(p.amount)}`),
    ...(change > 0 ? [`Cambio: ${formatCurrency(change)}`] : []),
    ...(settings?.receiptFooter ? ['', settings.receiptFooter] : []),
  ].join('\n')
}
