import { describe, expect, it } from 'vitest'
import { periodRange } from './period'

describe('periodRange', () => {
  it('calcula hoy, semana y mes', () => {
    expect(periodRange('hoy', '2026-12-20')).toEqual({ from: '2026-12-20', to: '2026-12-20' })
    expect(periodRange('semana', '2026-12-20')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(periodRange('mes', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
})
