import { cn } from '@/lib/cn'

const logoFile = __BRAND_LOGO_FILE__

/**
 * Muestra el logo oficial aportado por el propietario (public/brand/), sin alterarlo.
 * El logo es cuadrado (marca sobre el nombre): los tamaños priorizan su legibilidad, no el ancho.
 * Si aún no se ha aportado, muestra el nombre comercial en texto (no recrea el logo).
 */
export function BrandLogo({
  variant = 'dark',
  compact = false,
  size = 'md',
  className,
}: {
  variant?: 'dark' | 'light'
  compact?: boolean
  /** «lg» para pantallas de bienvenida (ingreso). */
  size?: 'md' | 'lg'
  className?: string
}) {
  if (logoFile) {
    const img = (
      <img
        src={`${import.meta.env.BASE_URL}${logoFile}`}
        alt="Podo Life Clínica Podológica"
        className={cn(
          compact
            ? 'size-full object-contain'
            : size === 'lg'
              ? 'h-24 w-auto max-w-full object-contain sm:h-28'
              : 'h-11 w-auto max-w-full object-contain',
          className,
        )}
        data-testid="brand-logo"
      />
    )
    // Sobre fondos oscuros, el logo se presenta en una placa blanca para conservar sus colores originales.
    if (variant === 'light' || compact) {
      return (
        <span
          className={cn(
            'inline-flex w-fit max-w-full items-center rounded-lg bg-white shadow-sm',
            compact ? 'size-12 p-0.5' : size === 'lg' ? 'rounded-xl p-2' : 'p-1',
          )}
        >
          {img}
        </span>
      )
    }
    return img
  }
  const light = variant === 'light'
  if (compact) {
    return (
      <span
        data-testid="brand-wordmark"
        className={cn(
          'font-display text-sm font-extrabold tracking-tight',
          light ? 'text-white' : 'text-ink-900',
          className,
        )}
        title="Podo Life — logo oficial pendiente de incorporar"
      >
        PL
      </span>
    )
  }
  return (
    <span
      data-testid="brand-wordmark"
      className={cn('flex flex-col leading-none', className)}
      title="Podo Life — logo oficial pendiente de incorporar"
    >
      <span className={cn('font-display text-lg font-extrabold tracking-tight', light ? 'text-white' : 'text-ink-900')}>
        Podo Life
      </span>
      <span
        className={cn(
          'mt-1 text-[0.6875rem] font-semibold tracking-[0.18em] uppercase',
          light ? 'text-teal-200' : 'text-teal-700',
        )}
      >
        Gestión
      </span>
    </span>
  )
}
