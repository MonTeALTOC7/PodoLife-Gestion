import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  clinicDateKey,
  endOfMonth,
  formatCurrency,
  formatPercent,
  greetingFor,
  normalizeSearch,
  startOfMonth,
  startOfWeek,
} from './format'

describe('formatCurrency', () => {
  it('formatea córdobas con dos decimales', () => {
    expect(formatCurrency(1234.5)).toBe('C$1,234.50')
    expect(formatCurrency('420.00')).toBe('C$420.00')
  })
  it('muestra guion para valores ausentes o inválidos', () => {
    expect(formatCurrency(null)).toBe('—')
    expect(formatCurrency(undefined)).toBe('—')
    expect(formatCurrency('abc')).toBe('—')
  })
})

describe('formatPercent', () => {
  it('convierte fracciones en porcentaje', () => {
    expect(formatPercent(0.2)).toBe('20%')
    expect(formatPercent('0.04')).toBe('4%')
  })
})

describe('fechas en America/Managua', () => {
  it('usa la fecha civil de Managua (UTC-6)', () => {
    // 2026-12-20 03:00 UTC = 2026-12-19 21:00 en Managua.
    expect(clinicDateKey(new Date('2026-12-20T03:00:00Z'))).toBe('2026-12-19')
    expect(clinicDateKey(new Date('2026-12-20T06:00:00Z'))).toBe('2026-12-20')
  })
  it('calcula semanas que empiezan en lunes', () => {
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14') // domingo → lunes anterior
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14')
  })
  it('suma días y meses cruzando año', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-01')
    expect(addMonths('2026-01-31', -1)).toBe('2025-12-01')
  })
  it('obtiene inicio y fin de mes, incluido febrero bisiesto', () => {
    expect(startOfMonth('2026-12-20')).toBe('2026-12-01')
    expect(endOfMonth('2026-12-20')).toBe('2026-12-31')
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29')
  })
  it('saluda según la hora local', () => {
    expect(greetingFor(new Date('2026-12-20T15:00:00Z'))).toBe('Buenos días') // 09:00
    expect(greetingFor(new Date('2026-12-20T20:00:00Z'))).toBe('Buenas tardes') // 14:00
    expect(greetingFor(new Date('2026-12-21T02:00:00Z'))).toBe('Buenas noches') // 20:00
  })
})

describe('normalizeSearch', () => {
  it('ignora acentos y mayúsculas', () => {
    expect(normalizeSearch('  Podología ')).toBe('podologia')
    expect(normalizeSearch('ALMACÉN')).toBe('almacen')
  })
})
