/**
 * Última actividad del usuario en este navegador (compartida entre pestañas por localStorage).
 * Es por dispositivo: el cierre por inactividad de un equipo no afecta a los demás.
 */
export const ACTIVITY_KEY = 'podolife-last-activity'
const SIGNOUT_REASON_KEY = 'podolife-cierre'

export function readActivity(): number | null {
  try {
    const value = Number(localStorage.getItem(ACTIVITY_KEY))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

export function markActivity(at = Date.now()) {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(at))
    sessionStorage.removeItem(SIGNOUT_REASON_KEY)
  } catch {
    /* sin almacenamiento */
  }
}

export function clearActivity() {
  try {
    localStorage.removeItem(ACTIVITY_KEY)
  } catch {
    /* sin almacenamiento */
  }
}

/** Motivo del último cierre automático, para mostrarlo una vez en la pantalla de ingreso. */
export function rememberSignOutReason(reason: 'inactividad') {
  try {
    sessionStorage.setItem(SIGNOUT_REASON_KEY, reason)
  } catch {
    /* sin almacenamiento */
  }
}

/** Lectura sin efectos (segura en modo estricto); se borra al volver a iniciar sesión. */
export function peekSignOutReason(): 'inactividad' | null {
  try {
    return sessionStorage.getItem(SIGNOUT_REASON_KEY) === 'inactividad' ? 'inactividad' : null
  } catch {
    return null
  }
}
