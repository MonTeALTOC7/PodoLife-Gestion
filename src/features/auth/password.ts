/** Requisitos de contraseña alineados con supabase/config.jsonc (mínimo 10, letras y dígitos). */
export function passwordProblem(value: string): string | null {
  if (value.length < 10) return 'Use al menos 10 caracteres.'
  if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(value) || !/\d/.test(value)) return 'Combine letras y números.'
  if (value.length > 72) return 'Use como máximo 72 caracteres.'
  return null
}

export const PASSWORD_HINT = 'Mínimo 10 caracteres, con letras y números.'

/** Ruta absoluta de la página de restablecimiento, respetando la base de despliegue. */
export function resetRedirectUrl(origin: string = window.location.origin): string {
  return `${origin}${import.meta.env.BASE_URL.replace(/\/?$/, '/')}restablecer`
}
