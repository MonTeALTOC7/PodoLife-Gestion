import { cn } from '@/lib/cn'

const logoFile = __BRAND_LOGO_FILE__

/**
 * Muestra el logo oficial aportado por el propietario (public/brand/), sin alterarlo.
 * Si aún no se ha aportado, muestra el nombre comercial en texto (no recrea el logo).
 */
export function BrandLogo({
  variant = 'dark',
  compact = false,
  className,
}: {
  variant?: 'dark' | 'light'
  compact?: boolean
  className?: string
}) {
  if (logoFile) {
    return (
      <img
        src={`${import.meta.env.BASE_URL}${logoFile}`}
        alt="Podo Life Clínica Podológica"
        className={cn('h-9 w-auto object-contain', compact && 'h-8', className)}
        data-testid="brand-logo"
      />
    )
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
