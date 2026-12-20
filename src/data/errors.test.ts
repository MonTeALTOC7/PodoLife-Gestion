import { describe, expect, it } from 'vitest'
import { AppError, toAppError } from './errors'

describe('toAppError', () => {
  it.each([
    ['23505', 'duplicate'],
    ['23503', 'in_use'],
    ['23514', 'invalid'],
    ['42501', 'forbidden'],
    ['PGRST116', 'not_found'],
  ])('traduce el código %s a %s', (code, kind) => {
    expect(toAppError({ code, message: 'x' }).kind).toBe(kind)
  })
  it('reconoce errores de red', () => {
    expect(toAppError(new TypeError('Failed to fetch')).kind).toBe('network')
  })
  it('traduce credenciales inválidas', () => {
    const e = toAppError({ name: 'AuthApiError', status: 400, message: 'Invalid login credentials' })
    expect(e.kind).toBe('auth')
    expect(e.message).toBe('Correo o contraseña incorrectos.')
  })
  it('conserva AppError existentes', () => {
    const original = new AppError('invalid', 'x')
    expect(toAppError(original)).toBe(original)
  })
  it('no expone mensajes técnicos al usuario', () => {
    const e = toAppError({ message: 'relation "foo" does not exist' })
    expect(e.kind).toBe('unknown')
    expect(e.message).not.toMatch(/relation/)
    expect(e.detail).toMatch(/relation/)
  })
})
