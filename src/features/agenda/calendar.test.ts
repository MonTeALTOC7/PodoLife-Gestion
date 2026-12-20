import { describe, expect, it } from 'vitest'
import { isDateKey, monthCells, rangeLabel, shiftDate } from './calendar'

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
