import { describe, expect, it } from 'vitest'
import { evaluar, fechaClinica, hayCopiaHoy, horaClinica, type Copia, type Ejecucion } from './estado.ts'

const copia = (creada: string, expirada = false): Copia => ({
  nombre: `respaldo-${Date.parse(creada)}`,
  creada,
  expirada,
})
const ejecucion = (creada: string, conclusion: string | null = 'success', estado = 'completed'): Ejecucion => ({
  id: Date.parse(creada),
  evento: 'schedule',
  estado,
  conclusion,
  creada,
  url: `https://example.test/runs/${Date.parse(creada)}`,
})

describe('fecha y hora de la clínica (UTC−6, sin horario de verano)', () => {
  it('convierte instantes UTC a la fecha y hora de Managua', () => {
    expect(fechaClinica('2026-12-21T05:59:00Z')).toBe('2026-12-20')
    expect(fechaClinica('2026-12-21T06:00:00Z')).toBe('2026-12-21')
    expect(horaClinica('2026-12-21T09:17:00Z')).toBe(3)
    expect(horaClinica('2026-07-01T09:17:00Z')).toBe(3)
  })
})

describe('copia del día (evita respaldos duplicados)', () => {
  const ahora = new Date('2026-12-21T19:23:00Z') // 13:23 en la clínica
  it('hay copia hoy si la última vigente es de la fecha de la clínica', () => {
    expect(hayCopiaHoy([copia('2026-12-21T09:20:00Z')], ahora)).toBe(true)
  })
  it('una copia de ayer en la noche (UTC de hoy) no cuenta como de hoy', () => {
    expect(hayCopiaHoy([copia('2026-12-21T05:30:00Z')], ahora)).toBe(false)
  })
  it('las copias expiradas o ajenas no cuentan', () => {
    expect(hayCopiaHoy([copia('2026-12-21T09:20:00Z', true)], ahora)).toBe(false)
    expect(hayCopiaHoy([{ nombre: 'playwright-report', creada: '2026-12-21T09:20:00Z', expirada: false }], ahora)).toBe(
      false,
    )
  })
})

describe('vigía', () => {
  it('con la copia de hoy no lanza otra ni alerta', () => {
    const r = evaluar(
      [copia('2026-12-21T09:20:00Z')],
      [ejecucion('2026-12-21T09:17:00Z')],
      new Date('2026-12-21T20:00:00Z'),
    )
    expect(r).toMatchObject({ copiaHoy: true, lanzar: false, alerta: null })
  })

  it('si el programador de GitHub omitió los intentos, lanza la copia que falta', () => {
    // Copia de ayer a las 09:00 en la clínica; hoy a las 07:00 todavía no hay copia (22 h): se lanza sin alertar.
    const r = evaluar(
      [copia('2026-12-20T15:00:00Z')],
      [ejecucion('2026-12-20T14:57:00Z')],
      new Date('2026-12-21T13:00:00Z'),
    )
    expect(r.copiaHoy).toBe(false)
    expect(r.lanzar).toBe(true)
    expect(r.alerta).toBeNull()
  })

  it('no lanza durante un respaldo en curso, poco después de otro intento o antes de las 4:00', () => {
    const copias = [copia('2026-12-20T09:20:00Z')]
    expect(
      evaluar(copias, [ejecucion('2026-12-21T12:00:00Z', null, 'in_progress')], new Date('2026-12-21T12:30:00Z'))
        .lanzar,
    ).toBe(false)
    expect(
      evaluar(copias, [ejecucion('2026-12-21T10:00:00Z', 'failure')], new Date('2026-12-21T13:00:00Z')).lanzar,
    ).toBe(false)
    expect(evaluar(copias, [], new Date('2026-12-21T08:00:00Z')).lanzar).toBe(false) // 02:00 en la clínica
  })

  it('alerta cuando la copia más reciente supera 26 h', () => {
    const r = evaluar([copia('2026-12-20T09:20:00Z')], [], new Date('2026-12-21T12:00:00Z'))
    expect(r.alerta?.motivo).toBe('sin_copia')
  })

  it('alerta cuando el último respaldo falló y no hubo copia después', () => {
    const r = evaluar(
      [copia('2026-12-21T09:20:00Z')],
      [ejecucion('2026-12-21T09:17:00Z'), ejecucion('2026-12-21T13:47:00Z', 'failure')],
      new Date('2026-12-21T14:30:00Z'),
    )
    expect(r.alerta?.motivo).toBe('fallo')
    expect(r.alerta?.texto).toContain('runs/')
  })

  it('una copia posterior al fallo resuelve la alerta', () => {
    const r = evaluar(
      [copia('2026-12-21T15:00:00Z')],
      [ejecucion('2026-12-21T13:47:00Z', 'failure'), ejecucion('2026-12-21T14:50:00Z', 'cancelled')],
      new Date('2026-12-21T16:00:00Z'),
    )
    expect(r.alerta).toBeNull()
  })

  it('sin ninguna copia vigente alerta y lanza', () => {
    const r = evaluar([], [], new Date('2026-12-21T15:00:00Z'))
    expect(r.alerta?.motivo).toBe('sin_copia')
    expect(r.lanzar).toBe(true)
  })
})
