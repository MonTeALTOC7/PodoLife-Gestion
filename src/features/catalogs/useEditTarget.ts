import { useState } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Registro en edición: por acción del usuario o por enlace directo (`?editar=<id>`, usado desde
 * la revisión de la carga inicial). Al cerrar se limpia el parámetro.
 */
export function useEditTarget<T extends { id: string }>(rows: readonly T[] | undefined) {
  const [params, setParams] = useSearchParams()
  const [target, setTarget] = useState<T | 'new' | null>(null)
  const requested = params.get('editar')
  const fromLink = requested && rows ? (rows.find((r) => r.id === requested) ?? null) : null
  const close = () => {
    setTarget(null)
    if (requested) {
      const next = new URLSearchParams(params)
      next.delete('editar')
      setParams(next, { replace: true })
    }
  }
  return { target: target ?? fromLink, open: setTarget, close }
}
