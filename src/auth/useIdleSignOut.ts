import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from './AuthContext'

/** Minutos sin actividad (en ninguna pestaña) antes de cerrar la sesión en este equipo. */
export const IDLE_MINUTES = 30
const KEY = 'podolife-last-activity'
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

function readLast(): number {
  try {
    return Number(localStorage.getItem(KEY)) || Date.now()
  } catch {
    return Date.now()
  }
}

/**
 * Cierre por inactividad: protege el equipo de recepción si queda desatendido. La actividad se
 * comparte entre pestañas mediante localStorage; la sesión de Supabase se renueva sola mientras haya uso.
 */
export function useIdleSignOut(minutes = IDLE_MINUTES) {
  const { signOut } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    let last = Date.now()
    let written = 0
    const touch = () => {
      last = Date.now()
      // Escritura espaciada para no saturar el almacenamiento.
      if (last - written > 15_000) {
        written = last
        try {
          localStorage.setItem(KEY, String(last))
        } catch {
          /* sin almacenamiento */
        }
      }
    }
    touch()
    for (const ev of EVENTS) window.addEventListener(ev, touch, { passive: true })
    const check = () => {
      const idle = Date.now() - Math.max(last, readLast())
      if (idle >= minutes * 60_000) {
        void signOut().finally(() => navigate('/ingresar', { replace: true, state: { reason: 'inactividad' } }))
      }
    }
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      for (const ev of EVENTS) window.removeEventListener(ev, touch)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [minutes, signOut, navigate])
}
