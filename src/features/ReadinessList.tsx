import { ArrowRight, CheckCircle2, Circle, CircleDashed } from 'lucide-react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/cn'
import type { ReadinessCheck } from './readiness'

export function ReadinessList({ checks }: { checks: ReadinessCheck[] }) {
  return (
    <ul className="divide-y divide-line">
      {checks.map((c) => (
        <li key={c.id}>
          <Link to={c.href} className="group flex items-center gap-3 px-5 py-3 hover:bg-ink-50/70">
            <span aria-hidden>
              {c.done === null ? (
                <CircleDashed className="size-5 text-ink-300" />
              ) : c.done ? (
                <CheckCircle2 className="size-5 text-leaf-500" />
              ) : (
                <Circle className="size-5 text-ink-300" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className={cn('text-sm font-medium', c.done ? 'text-ink-700' : 'text-ink-900')}>{c.label}</span>
                <span className="sr-only">
                  {c.done === null ? '(sin determinar)' : c.done ? '(completo)' : '(pendiente)'}
                </span>
                {!c.done && c.viaInitialLoad && <Badge tone="teal">Datos iniciales</Badge>}
              </span>
              <span className="block text-xs text-ink-500">{c.detail}</span>
            </span>
            <ArrowRight
              aria-hidden
              className="size-4 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500"
            />
          </Link>
        </li>
      ))}
    </ul>
  )
}
