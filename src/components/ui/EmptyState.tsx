import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export function EmptyState({
  icon,
  title,
  description,
  actions,
  className,
  compact = false,
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center text-center',
        compact ? 'gap-2 px-4 py-8' : 'gap-3 px-6 py-14',
        className,
      )}
    >
      {icon && (
        <span
          aria-hidden
          className={cn(
            'grid place-items-center rounded-2xl bg-gradient-to-br from-teal-50 to-ink-50 text-teal-700 ring-1 ring-teal-100',
            compact ? 'size-11' : 'size-14',
          )}
        >
          {icon}
        </span>
      )}
      <div className="max-w-md">
        <p className={cn('font-display font-semibold text-ink-900', compact ? 'text-sm' : 'text-base')}>{title}</p>
        {description && <p className="mt-1 text-sm text-ink-500">{description}</p>}
      </div>
      {actions && <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  )
}
