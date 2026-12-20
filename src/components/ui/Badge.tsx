import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type BadgeTone = 'neutral' | 'brand' | 'teal' | 'success' | 'warning' | 'danger'

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-ink-100 text-ink-700 ring-ink-200',
  brand: 'bg-ink-900 text-white ring-ink-900',
  teal: 'bg-teal-50 text-teal-800 ring-teal-200',
  success: 'bg-leaf-50 text-leaf-800 ring-leaf-100',
  warning: 'bg-amber-50 text-amber-800 ring-amber-100',
  danger: 'bg-rose-50 text-rose-700 ring-rose-100',
}

export function Badge({
  tone = 'neutral',
  children,
  className,
  dot = false,
  wrap = false,
}: {
  tone?: BadgeTone
  children: ReactNode
  className?: string
  dot?: boolean
  /** Permite que un texto largo pase a otra línea en vez de desbordar celdas estrechas. */
  wrap?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        wrap ? 'rounded-lg break-words whitespace-normal' : 'rounded-full whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}
