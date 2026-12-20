import { useCallback, useRef } from 'react'

/**
 * Identificador de solicitud para escrituras idempotentes: se conserva mientras el contenido no
 * cambie (reintentos, doble clic) y se renueva cuando la persona modifica los datos.
 */
export function useRequestId() {
  const last = useRef<{ fingerprint: string; id: string } | null>(null)
  const idFor = useCallback((content: unknown) => {
    const fingerprint = JSON.stringify(content)
    if (last.current?.fingerprint !== fingerprint) last.current = { fingerprint, id: crypto.randomUUID() }
    return last.current.id
  }, [])
  const reset = useCallback(() => {
    last.current = null
  }, [])
  return { idFor, reset }
}
