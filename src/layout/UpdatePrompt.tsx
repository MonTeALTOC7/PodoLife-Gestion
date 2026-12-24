import { RefreshCw } from 'lucide-react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from '@/components/ui/Button'

/** Aviso de nueva versión de la PWA: el usuario decide cuándo actualizar. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    // Una aplicación que queda abierta días busca la versión nueva sin esperar a que la cierren:
    // cada 15 minutos y al volver a la pestaña.
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => {
        if (navigator.onLine && document.visibilityState === 'visible') void registration.update().catch(() => {})
      }
      setInterval(check, 15 * 60_000)
      document.addEventListener('visibilitychange', check)
    },
  })

  if (!needRefresh) return null
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-20 z-[70] mx-auto flex max-w-md animate-slide-up items-center gap-3 rounded-xl bg-ink-900 px-4 py-3 text-sm text-white shadow-pop md:bottom-6"
    >
      <RefreshCw aria-hidden className="size-4 text-teal-200" />
      <span className="flex-1">Hay una nueva versión disponible.</span>
      <Button
        size="sm"
        variant="ghost"
        className="text-ink-200 hover:bg-white/10 hover:text-white"
        onClick={() => setNeedRefresh(false)}
      >
        Después
      </Button>
      <Button size="sm" variant="accent" onClick={() => void updateServiceWorker(true)}>
        Actualizar
      </Button>
    </div>
  )
}
