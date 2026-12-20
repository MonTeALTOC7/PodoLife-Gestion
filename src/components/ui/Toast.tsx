import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

type ToastTone = 'success' | 'error' | 'info'
interface ToastItem {
  id: number
  tone: ToastTone
  title: string
  description?: string
}

interface ToastApi {
  show(toast: Omit<ToastItem, 'id'>): void
  success(title: string, description?: string): void
  error(title: string, description?: string): void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), [])

  const show = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = ++seq.current
      setItems((list) => [...list.slice(-3), { ...toast, id }])
      window.setTimeout(() => dismiss(id), toast.tone === 'error' ? 8000 : 4500)
    },
    [dismiss],
  )

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (title, description) => show({ tone: 'success', title, description }),
      error: (title, description) => show({ tone: 'error', title, description }),
    }),
    [show],
  )

  return (
    <ToastContext value={api}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:right-6 md:bottom-6 md:left-auto md:items-end"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex w-full max-w-sm animate-slide-up items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-pop"
          >
            <span aria-hidden className="mt-0.5">
              {t.tone === 'success' && <CheckCircle2 className="size-5 text-leaf-700" />}
              {t.tone === 'error' && <XCircle className="size-5 text-rose-700" />}
              {t.tone === 'info' && <Info className="size-5 text-teal-700" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn('text-sm font-semibold', t.tone === 'error' ? 'text-rose-700' : 'text-ink-900')}>
                {t.title}
              </p>
              {t.description && <p className="mt-0.5 text-sm text-ink-600">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Cerrar notificación"
              className="grid size-6 place-items-center rounded text-ink-500 hover:bg-ink-100 hover:text-ink-700"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext>
  )
}

export function useToast(): ToastApi {
  const api = use(ToastContext)
  if (!api) throw new Error('useToast debe usarse dentro de ToastProvider')
  return api
}
