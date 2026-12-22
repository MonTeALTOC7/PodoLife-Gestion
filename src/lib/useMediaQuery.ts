import { useSyncExternalStore } from 'react'

/** Estado de una media query (p. ej. teléfono) que se actualiza al girar o redimensionar. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {}
      const mql = window.matchMedia(query)
      mql.addEventListener('change', notify)
      return () => mql.removeEventListener('change', notify)
    },
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  )
}

/** Teléfono: por debajo del punto de quiebre `md` (768 px). */
export const PHONE_QUERY = '(max-width: 767px)'
