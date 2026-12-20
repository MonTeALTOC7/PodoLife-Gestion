import { describe, expect, it } from 'vitest'
import { passwordProblem, resetRedirectUrl } from './password'

describe('contraseña', () => {
  it('exige longitud, letras y números', () => {
    expect(passwordProblem('corta1')).toMatch(/10/)
    expect(passwordProblem('soloLetrasLargas')).toMatch(/números/)
    expect(passwordProblem('1234567890')).toMatch(/letras/)
    expect(passwordProblem('Clinica2026segura')).toBeNull()
  })

  it('arma el enlace de restablecimiento con la base de despliegue', () => {
    expect(resetRedirectUrl('https://ejemplo.test')).toMatch(/^https:\/\/ejemplo\.test\/.*restablecer$/)
  })
})
