import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { markActivity, readActivity, rememberSignOutReason } from './activity'
import { useAuth } from './AuthContext'

/** Minutos sin actividad (en ninguna pestaña de este equipo) antes de cerrar la sesión en este equipo. */
export const IDLE_MINUTES = 30
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

/**
 * Cierre por inactividad: protege el equipo de recepción si queda desatendido. Solo cierra la
 * sesión de este dispositivo (alcance local). Montar el componente o recargar la página NO cuenta
 * como actividad: se parte de la última actividad registrada (al iniciar sesión o al interactuar),
 * de modo que una recarga tras 30 minutos sin uso también bloquea.
 */
export function useIdleSignOut(minutes = IDLE_MINUTES) {
  const { signOut } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    // Sin registro previo (sesión anterior a esta versión) se toma el montaje como referencia.
    if (readActivity() === null) markActivity()
    let last = readActivity() ?? Date.now()
    let written = last
    let closing = false
    const touch = () => {
      last = Date.now()
      // Escritura espaciada para no saturar el almacenamiento.
      if (last - written > 15_000) {
        written = last
        markActivity(last)
      }
    }
    const check = () => {
      if (closing) return
      const idle = Date.now() - Math.max(last, readActivity() ?? 0)
      if (idle >= minutes * 60_000) {
        closing = true
        rememberSignOutReason('inactividad')
        void signOut().finally(() => navigate('/ingresar', { replace: true, state: { reason: 'inactividad' } }))
      }
    }
    check()
    for (const ev of EVENTS) window.addEventListener(ev, touch, { passive: true })
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      for (const ev of EVENTS) window.removeEventListener(ev, touch)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [minutes, signOut, navigate])
}
