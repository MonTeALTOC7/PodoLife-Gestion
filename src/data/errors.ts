/** Errores de datos normalizados con mensajes comprensibles para el usuario. */
export type AppErrorKind =
  | 'network'
  | 'auth'
  | 'forbidden'
  | 'duplicate'
  | 'in_use'
  | 'invalid'
  | 'not_found'
  /** Conflicto de concurrencia: otra persona o dispositivo cambió o reservó lo mismo. */
  | 'conflict'
  /** La operación es posible pero exige confirmación explícita (p. ej. sobreturno). */
  | 'needs_confirmation'
  | 'unknown'

export class AppError extends Error {
  readonly kind: AppErrorKind
  readonly detail?: string

  constructor(kind: AppErrorKind, message: string, detail?: string) {
    super(message)
    this.name = 'AppError'
    this.kind = kind
    this.detail = detail
  }
}

interface PgLikeError {
  code?: string
  message?: string
  details?: string | null
  hint?: string | null
  status?: number
  name?: string
}

/** Mensajes de PostgreSQL generados por el motor (no redactados para el usuario). */
function isTechnical(message: string): boolean {
  return !message || /violates|constraint|relation|column|syntax|conflicting key/i.test(message)
}

/** Traduce errores de PostgREST/PostgreSQL/Auth a AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const e = (error ?? {}) as PgLikeError
  // La clínica tiene una sola sede: los avisos del servidor no la nombran.
  const message =
    typeof e.message === 'string' ? e.message.replace(/ de la sucursal(?= está)| en esta sucursal/g, '') : ''

  if (error instanceof TypeError && /fetch|network|load failed/i.test(message)) {
    return new AppError('network', 'No hay conexión con el servidor. Verifique su red e intente de nuevo.', message)
  }

  switch (e.code) {
    // Contención entre transacciones simultáneas (bloqueo mutuo o serialización): PostgreSQL deshizo
    // la operación completa, así que repetirla es seguro.
    case '40P01':
    case '40001':
      // La planilla detectó comisiones nuevas durante la aprobación: su mensaje indica a quién recalcular.
      if (e.hint === 'comisiones_cambiaron') return new AppError('conflict', message, message)
      return new AppError(
        'conflict',
        'Otra operación simultánea afectó los mismos datos. Actualice e intente de nuevo.',
        message,
      )
    case '23P01':
      return new AppError(
        'conflict',
        isTechnical(message) ? 'El horario se superpone con otro registro. Actualice y elija otro horario.' : message,
        message,
      )
    case 'P0001':
      // Reglas de negocio de PostgreSQL: su mensaje ya está redactado para el usuario.
      if (e.hint === 'agenda_version') return new AppError('conflict', message, message)
      if (e.hint === 'agenda_requiere_confirmacion') return new AppError('needs_confirmation', message, message)
      // Otra regla activa del mismo alcance ya cubre esas fechas (posible edición simultánea).
      if (e.hint === 'comision_superpuesta') return new AppError('conflict', message, message)
      // Ventas e inventario: el estado cambió mientras se preparaba la operación (precio vigente,
      // existencia vendida por otro dispositivo, cita ya cobrada o solicitud repetida con otro contenido).
      if (
        e.hint === 'venta_precio' ||
        e.hint === 'inventario_insuficiente' ||
        e.hint === 'cita_cobrada' ||
        e.hint === 'solicitud_distinta' ||
        e.hint === 'costo_duplicado'
      )
        return new AppError('conflict', message, message)
      return new AppError('invalid', message || 'La operación no cumple las reglas de la clínica.', message)
    case 'P0002':
      return new AppError('not_found', message || 'No se encontró el registro solicitado.', message)
    case '23505':
      return new AppError('duplicate', 'Ya existe un registro con ese código o nombre.', message)
    case '23503':
      return new AppError(
        'in_use',
        'No se puede completar: el registro está relacionado con otros datos. Puede desactivarlo en su lugar.',
        message,
      )
    case '23514':
      if (!isTechnical(message)) return new AppError('invalid', message, message)
      return new AppError('invalid', 'Algún dato no cumple las reglas de validación.', message)
    case '23502':
    case '22P02':
    case '22001':
      return new AppError('invalid', 'Algún dato no cumple las reglas de validación.', message)
    case '42501':
      return new AppError('forbidden', 'Su usuario no tiene permiso para esta operación.', message)
    case 'PGRST116':
      return new AppError('not_found', 'No se encontró el registro solicitado.', message)
  }

  if (e.name === 'AuthApiError' || e.name === 'AuthError' || e.status === 400 || e.status === 401) {
    if (/invalid login credentials/i.test(message)) {
      return new AppError('auth', 'Correo o contraseña incorrectos.', message)
    }
    if (/email not confirmed/i.test(message)) {
      return new AppError('auth', 'El correo aún no está confirmado.', message)
    }
    return new AppError('auth', 'No fue posible validar la sesión. Ingrese nuevamente.', message)
  }

  if (/failed to fetch|networkerror|network request failed/i.test(message)) {
    return new AppError('network', 'No hay conexión con el servidor. Verifique su red e intente de nuevo.', message)
  }

  return new AppError('unknown', 'Ocurrió un error inesperado. Intente nuevamente.', message || String(error))
}
