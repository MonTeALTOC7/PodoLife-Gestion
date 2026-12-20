/** Errores de datos normalizados con mensajes comprensibles para el usuario. */
export type AppErrorKind =
  | 'network'
  | 'auth'
  | 'forbidden'
  | 'duplicate'
  | 'in_use'
  | 'invalid'
  | 'not_found'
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
  status?: number
  name?: string
}

/** Traduce errores de PostgREST/PostgreSQL/Auth a AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const e = (error ?? {}) as PgLikeError
  const message = typeof e.message === 'string' ? e.message : ''

  if (error instanceof TypeError && /fetch|network|load failed/i.test(message)) {
    return new AppError('network', 'No hay conexión con el servidor. Verifique su red e intente de nuevo.', message)
  }

  switch (e.code) {
    case '23505':
      return new AppError('duplicate', 'Ya existe un registro con ese código o nombre.', message)
    case '23503':
      return new AppError(
        'in_use',
        'No se puede completar: el registro está relacionado con otros datos. Puede desactivarlo en su lugar.',
        message,
      )
    case '23514':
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
