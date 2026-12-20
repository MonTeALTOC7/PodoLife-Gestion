import { describe, expect, it } from 'vitest'
import { isDateKey, layoutLanes, monthCells, rangeLabel, shiftDate, viewRange } from './calendar'

describe('calendario de agenda', () => {
  it('genera semanas completas que empiezan en lunes', () => {
    const cells = monthCells('2026-12-20')
    expect(cells.length % 7).toBe(0)
    expect(cells[0]).toBe('2026-11-30')
    expect(cells).toContain('2026-12-31')
    expect(cells.at(-1)).toBe('2027-01-03')
  })
  it('no excede seis semanas', () => {
    expect(monthCells('2026-08-15').length).toBeLessThanOrEqual(42)
  })
  it('desplaza según la vista', () => {
    expect(shiftDate('dia', '2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDate('semana', '2026-12-20', -1)).toBe('2026-12-13')
    expect(shiftDate('mes', '2026-12-20', 1)).toBe('2027-01-01')
  })
  it('describe el rango visible', () => {
    expect(rangeLabel('dia', '2026-12-20')).toBe('domingo, 20 de diciembre de 2026')
    expect(rangeLabel('mes', '2026-12-20')).toBe('diciembre de 2026')
    expect(rangeLabel('semana', '2026-12-20')).toMatch(/^14 dic.* – 20 dic.* 2026$/)
  })
  it('valida fechas de la URL', () => {
    expect(isDateKey('2026-12-20')).toBe(true)
    expect(isDateKey('2026-13-40')).toBe(false)
    expect(isDateKey('hoy')).toBe(false)
    expect(isDateKey(null)).toBe(false)
  })
})

describe('carriles de citas superpuestas', () => {
  const ev = (s: number, e: number) => ({ s, e })
  it('asigna carriles solo dentro de cada grupo superpuesto', () => {
    const placed = layoutLanes(
      [ev(0, 60), ev(30, 90), ev(60, 120), ev(200, 230)],
      (x) => x.s,
      (x) => x.e,
    )
    const by = (s: number) => placed.find((p) => p.item.s === s)!
    expect(by(0)).toMatchObject({ lane: 0, lanes: 2 })
    expect(by(30)).toMatchObject({ lane: 1, lanes: 2 })
    expect(by(60)).toMatchObject({ lane: 0, lanes: 2 })
    expect(by(200)).toMatchObject({ lane: 0, lanes: 1 })
  })
})

describe('rango de la vista', () => {
  it('la semana cubre de lunes a lunes en hora local', () => {
    const r = viewRange('semana', '2026-12-23')
    expect(r.days[0]).toBe('2026-12-21')
    expect(r.days).toHaveLength(7)
    expect(r.from).toBe('2026-12-21T06:00:00.000Z')
    expect(r.to).toBe('2026-12-28T06:00:00.000Z')
  })
})
