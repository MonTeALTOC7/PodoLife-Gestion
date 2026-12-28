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
  it('usa el mensaje de las reglas de negocio de PostgreSQL', () => {
    const e = toAppError({ code: 'P0001', message: 'Indique el motivo de la cancelación.' })
    expect(e.kind).toBe('invalid')
    expect(e.message).toBe('Indique el motivo de la cancelación.')
  })
  it('distingue conflictos de versión y confirmaciones', () => {
    expect(toAppError({ code: 'P0001', hint: 'agenda_version', message: 'x' }).kind).toBe('conflict')
    expect(toAppError({ code: 'P0001', hint: 'comision_superpuesta', message: 'x' }).kind).toBe('conflict')
    for (const hint of [
      'venta_precio',
      'inventario_insuficiente',
      'cita_cobrada',
      'solicitud_distinta',
      'costo_duplicado',
    ])
      expect(toAppError({ code: 'P0001', hint, message: 'x' }).kind).toBe('conflict')
    const planilla = toAppError({
      code: '40001',
      hint: 'comisiones_cambiaron',
      message: 'Las comisiones de A cambiaron.',
    })
    expect(planilla.kind).toBe('conflict')
    expect(planilla.message).toBe('Las comisiones de A cambiaron.')
    expect(toAppError({ code: 'P0001', hint: 'venta_pagos', message: 'Pagos' }).kind).toBe('invalid')
    expect(toAppError({ code: 'P0001', hint: 'agenda_solicitud_distinta', message: 'x' }).kind).toBe('invalid')
    expect(toAppError({ code: 'P0001', hint: 'agenda_requiere_confirmacion', message: 'x' }).kind).toBe(
      'needs_confirmation',
    )
  })
  it('traduce solapamientos (exclusión) sin exponer el mensaje técnico', () => {
    const tecnico = toAppError({ code: '23P01', message: 'conflicting key value violates exclusion constraint "x"' })
    expect(tecnico.kind).toBe('conflict')
    expect(tecnico.message).not.toMatch(/constraint/)
    const redactado = toAppError({ code: '23P01', message: 'El técnico ya tiene una cita en ese horario.' })
    expect(redactado.message).toBe('El técnico ya tiene una cita en ese horario.')
  })
  it('traduce la contención entre transacciones (bloqueo mutuo, serialización) a conflicto', () => {
    for (const code of ['40P01', '40001']) {
      const e = toAppError({ code, message: 'deadlock detected' })
      expect(e.kind).toBe('conflict')
      expect(e.message).not.toMatch(/deadlock/)
      expect(e.detail).toBe('deadlock detected')
    }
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
