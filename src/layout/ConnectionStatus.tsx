import { cn } from '@/lib/cn'
import { useConnectionStatus, type ConnectionState } from './useConnectionStatus'

const labels: Record<ConnectionState, string> = {
  online: 'Conectado',
  checking: 'Verificando…',
  offline: 'Sin conexión',
  error: 'Error de conexión',
}

const dot: Record<ConnectionState, string> = {
  online: 'bg-leaf-500',
  checking: 'bg-ink-400 animate-pulse',
  offline: 'bg-rose-700',
  error: 'bg-amber-800',
}

export function ConnectionStatus() {
  const state = useConnectionStatus()
  return (
    <span
      role="status"
      aria-live="polite"
      title={`Estado de conexión: ${labels[state]}`}
      data-state={state}
      data-testid="connection-status"
      className="inline-flex items-center gap-2 rounded-full p-1.5 text-xs font-medium text-ink-600 sm:border sm:border-line sm:bg-surface sm:px-2.5 sm:py-1"
    >
      <span aria-hidden className={cn('size-2 rounded-full', dot[state])} />
      <span className="max-sm:sr-only">{labels[state]}</span>
    </span>
  )
}
