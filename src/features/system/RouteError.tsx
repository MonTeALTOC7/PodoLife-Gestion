import { useRouteError } from 'react-router'
import { Button } from '@/components/ui/Button'

/** Límite de error de rutas: evita pantallas en blanco ante fallos inesperados. */
export function RouteError() {
  const error = useRouteError()
  const message = error instanceof Error ? error.message : 'Error inesperado.'
  return (
    <div className="grid min-h-[60dvh] place-items-center px-4">
      <div role="alert" className="max-w-md text-center">
        <h1 className="font-display text-xl font-bold text-ink-900">Algo salió mal</h1>
        <p className="mt-2 text-sm text-ink-600">{message}</p>
        <Button className="mt-4" onClick={() => window.location.reload()}>
          Recargar
        </Button>
      </div>
    </div>
  )
}
