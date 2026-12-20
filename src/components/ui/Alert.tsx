import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

type Tone = 'info' | 'success' | 'warning' | 'danger'

const styles: Record<Tone, { box: string; icon: ReactNode }> = {
  info: { box: 'bg-teal-50 border-teal-200 text-ink-800', icon: <Info className="size-5 text-teal-700" /> },
  success: { box: 'bg-leaf-50 border-leaf-100 text-ink-800', icon: <CheckCircle2 className="size-5 text-leaf-700" /> },
  warning: {
    box: 'bg-amber-50 border-amber-100 text-ink-800',
    icon: <AlertTriangle className="size-5 text-amber-800" />,
  },
  danger: { box: 'bg-rose-50 border-rose-100 text-ink-800', icon: <XCircle className="size-5 text-rose-700" /> },
}

export function Alert({
  tone = 'info',
  title,
  children,
  actions,
  className,
}: {
  tone?: Tone
  title?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  const s = styles[tone]
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-xl border px-4 py-3 text-sm', s.box, className)}
    >
      <span aria-hidden className="mt-0.5 shrink-0">
        {s.icon}
      </span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold text-ink-900">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'text-ink-700')}>{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-start gap-2">{actions}</div>}
    </div>
  )
}
