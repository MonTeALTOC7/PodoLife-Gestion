import { describe, expect, it } from 'vitest'
import { mondayOf, parseMoney, payrollNet, payrollPeriods, weekPeriod } from './money'

describe('parseMoney', () => {
  it('acepta coma o punto decimal y separador de miles', () => {
    expect(parseMoney('1250')).toBe(1250)
    expect(parseMoney('1,250.50')).toBe(1250.5)
    expect(parseMoney('1250,5')).toBe(1250.5)
    expect(parseMoney(' 80.00 ')).toBe(80)
  })
  it('rechaza textos, negativos y más de dos decimales', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('-5')).toBeNull()
    expect(parseMoney('1.234')).toBeNull()
  })
})

describe('payrollNet', () => {
  it('calcula ordinario, bruto, deducciones y neto como la base de datos', () => {
    expect(
      payrollNet({
        monthlyBaseSalary: 9000,
        salaryDayDivisor: 30,
        days: 15,
        commissions: 232,
        extras: 100,
        advanceDeduction: 300,
        otherDeductions: 0,
      }),
    ).toEqual({ ordinary: 4500, gross: 4832, deductions: 300, net: 4532 })
  })
  it('resta el préstamo y no paga ordinario en «solo comisiones»', () => {
    const base = { monthlyBaseSalary: 9000, salaryDayDivisor: 30, days: 15, commissions: 137, extras: 0 }
    expect(payrollNet({ ...base, advanceDeduction: 0, otherDeductions: 0, loan: 500 })).toEqual({
      ordinary: 4500,
      gross: 4637,
      deductions: 500,
      net: 4137,
    })
    expect(payrollNet({ ...base, advanceDeduction: 0, otherDeductions: 0, payMode: 'solo_comision' })).toEqual({
      ordinary: 0,
      gross: 137,
      deductions: 0,
      net: 137,
    })
  })
})

describe('payrollPeriods', () => {
  it('quincenas y mes completo, incluido febrero', () => {
    expect(payrollPeriods('2027-02')).toEqual({
      mes: { start: '2027-02-01', end: '2027-02-28', label: 'Mes completo' },
      q1: { start: '2027-02-01', end: '2027-02-15', label: '1.ª quincena' },
      q2: { start: '2027-02-16', end: '2027-02-28', label: '2.ª quincena' },
    })
  })
})

describe('semana de planilla', () => {
  it('va de lunes a domingo aunque cruce de mes', () => {
    expect(mondayOf('2027-03-03')).toBe('2027-03-01')
    expect(mondayOf('2027-03-07')).toBe('2027-03-01')
    expect(weekPeriod('2027-03-29')).toMatchObject({ start: '2027-03-29', end: '2027-04-04' })
  })
})
