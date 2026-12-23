import type { CSSProperties, ReactNode } from 'react'
import { BrandLogo } from '@/components/BrandLogo'
import { cn } from '@/lib/cn'
import { useSettings } from '@/data/queries'
import { formatDateTime } from '@/lib/format'
import { useInPrintArea } from './print-context'

export interface DocumentMeta {
  label: string
  value: ReactNode
}

/** Texto seguro para una regla `content:` de CSS. */
const cssText = (s: string) => `"${s.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ')}"`

/**
 * Plantilla común de los documentos imprimibles (comprobantes, arqueos, kárdex y reportes):
 * logo oficial, datos de la clínica, título, número, período y fecha de emisión. Al imprimir, las
 * páginas repiten un encabezado breve y numeran «Página n de N»; las tablas repiten sus títulos.
 * Diseñada para leerse bien también en blanco y negro (bordes y pesos, no solo colores).
 */
export function PrintDocument({
  title,
  number,
  period,
  meta,
  status,
  variant = 'report',
  children,
  footer,
  className,
}: {
  title: string
  /** Numeración del documento (comprobante, caja, planilla), si corresponde. */
  number?: string
  /** Período o fecha a la que se refiere el documento. */
  period?: string
  /** Datos adicionales del encabezado (cliente, sucursal, colaborador…). */
  meta?: DocumentMeta[]
  /** Aviso destacado (por ejemplo, documento anulado). */
  status?: ReactNode
  /** «receipt»: formato compacto para entregar (una página, sin numeración). «slip»: una página por documento. */
  variant?: 'report' | 'receipt' | 'slip'
  children: ReactNode
  footer?: ReactNode
  className?: string
}) {
  const settings = useSettings().data
  const inPrint = useInPrintArea()
  const tradeName = settings?.tradeName || 'Podo Life Clínica Podológica'
  const issued = formatDateTime(new Date().toISOString())
  const compact = variant === 'receipt'
  const running = [title, number, period].filter(Boolean).join(' · ')
  const contact = [settings?.address, settings?.phone ? `Tel. ${settings.phone}` : null].filter(Boolean).join(' · ')
  const legal = [settings?.legalName, settings?.taxId ? `RUC ${settings.taxId}` : null].filter(Boolean).join(' · ')

  return (
    <article
      className={cn(
        'doc text-ink-900',
        compact ? 'doc-receipt mx-auto w-full max-w-sm text-sm' : 'doc-report w-full text-sm',
        variant === 'slip' && 'doc-slip',
        className,
      )}
      aria-label={[title, number].filter(Boolean).join(' ')}
    >
      {inPrint && variant === 'report' && (
        <style>
          {`@page doc-report { @top-left { content: ${cssText(tradeName)}; } @top-right { content: ${cssText(running)}; } }` +
            '@page doc-report:first { @top-left { content: none; } @top-right { content: none; } }'}
        </style>
      )}
      {compact ? (
        <header className="flex flex-col items-center gap-0.5 border-b-2 border-teal-700 pb-2 text-center">
          <BrandLogo className="h-14 w-auto" />
          <p className="font-display text-base font-bold">{tradeName}</p>
          {legal && <p className="text-xs text-ink-600">{legal}</p>}
          {contact && <p className="text-xs text-ink-600">{contact}</p>}
          <p className="mt-1.5 font-display text-sm font-bold tracking-wide text-teal-800 uppercase">{title}</p>
          {number && <p className="font-display text-lg leading-tight font-bold tabular-nums">{number}</p>}
          <p className="text-[0.6875rem] font-medium text-ink-600">
            Comprobante interno · no válido como factura fiscal
          </p>
        </header>
      ) : (
        <header className="flex items-start justify-between gap-6 border-b-2 border-teal-700 pb-3">
          <div className="flex min-w-0 items-start gap-3">
            <BrandLogo className="h-16 w-auto shrink-0" />
            <div className="min-w-0 pt-1">
              <p className="font-display text-base font-bold">{tradeName}</p>
              {legal && <p className="text-xs text-ink-600">{legal}</p>}
              {contact && <p className="text-xs text-ink-600">{contact}</p>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-display text-lg leading-tight font-bold text-teal-800">{title}</p>
            {number && <p className="font-display text-base font-bold tabular-nums">N.º {number}</p>}
            {period && <p className="text-xs text-ink-700">{period}</p>}
            <p className="text-[0.6875rem] text-ink-500">Emitido: {issued}</p>
          </div>
        </header>
      )}

      {meta && meta.length > 0 && (
        <dl
          className={cn(
            'grid gap-x-4 gap-y-0.5 border-b border-ink-200 py-2 text-xs',
            compact ? 'grid-cols-[auto_1fr]' : 'grid-cols-[auto_1fr_auto_1fr]',
          )}
        >
          {meta.map((m) => (
            <div key={m.label} className="contents">
              <dt className="text-ink-500">{m.label}</dt>
              <dd className="font-medium">{m.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {status && (
        <p className="mt-3 border-2 border-rose-700 px-3 py-1.5 text-center text-sm font-bold text-rose-800 print:border-ink-900 print:text-ink-900">
          {status}
        </p>
      )}

      <div className={cn('flex flex-col', compact ? 'gap-2 pt-2' : 'gap-4 pt-4')}>{children}</div>

      <footer
        className={cn(
          'border-t border-ink-200 pt-2 text-[0.6875rem] text-ink-500',
          compact ? 'mt-3' : 'mt-5',
          compact ? 'text-center' : 'flex justify-between gap-4',
        )}
      >
        {footer ?? <span>Documento generado con Podo Life Gestión</span>}
        {compact ? <p>Emitido: {issued}</p> : <span>Emitido: {issued}</span>}
      </footer>
    </article>
  )
}

/**
 * Tamaño de un monto que siempre cabe en su tarjeta: se calcula con el ancho real del contenedor
 * (unidades `cqw`) y el número de caracteres, así C$ 1,234,567.89 y C$ -0.50 usan la misma regla
 * en pantalla, en teléfono y en el PDF. Nunca pasa de 1.125 rem ni baja de 0.7 rem.
 */
export function fitAmountStyle(value: ReactNode): CSSProperties | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const chars = Math.max(String(value).length, 6)
  // ≈0.62 em por carácter en cifras tabulares con la tipografía de títulos.
  return { fontSize: `clamp(0.7rem, calc(100cqw / ${(chars * 0.62).toFixed(2)}), 1.125rem)` }
}

/** Indicadores destacados de un documento (totales del período). */
export function DocumentKpis({
  items,
  columns = 4,
}: {
  items: { label: string; value: ReactNode; hint?: ReactNode; strong?: boolean }[]
  /** Columnas en pantalla ancha y en papel (3 para seis cifras, 4 por defecto). */
  columns?: 3 | 4
}) {
  return (
    <div
      className={cn(
        'doc-kpis grid grid-cols-2 gap-2',
        columns === 3 ? 'sm:grid-cols-3 print:grid-cols-3' : 'sm:grid-cols-4 print:grid-cols-4',
      )}
    >
      {items.map((k) => (
        <div
          key={k.label}
          className={cn(
            'min-w-0 rounded-md border px-3 py-2 [container-type:inline-size]',
            k.strong ? 'border-2 border-teal-700' : 'border-ink-300',
          )}
        >
          <p className="text-[0.6875rem] leading-tight font-semibold tracking-wide text-ink-600 uppercase">{k.label}</p>
          <p
            className="doc-kpi-value mt-0.5 font-display leading-tight font-bold whitespace-nowrap tabular-nums"
            style={fitAmountStyle(k.value)}
          >
            {k.value}
          </p>
          {k.hint && <p className="text-[0.6875rem] text-ink-500">{k.hint}</p>}
        </div>
      ))}
    </div>
  )
}
