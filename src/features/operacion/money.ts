/** Monto en córdobas escrito por la persona: «1,250.50», «1250,5» o «1250». null si no es válido. */
export function parseMoney(text: string): number | null {
  let t = text.trim().replace(/\s/g, '')
  if (!t) return null
  // «1,250.50» → miles con coma; «1250,50» → coma decimal.
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, '')
  else t = t.replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Number(t)
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Neto de una línea de planilla tal como lo calcula approve_payroll. */
export function payrollNet(input: {
  monthlyBaseSalary: number
  salaryDayDivisor: number
  days: number
  commissions: number
  extras: number
  bonus?: number
  advanceDeduction: number
  otherDeductions: number
  inss?: number
  ir?: number
  /** Cuota de préstamo. */
  loan?: number
  /** «solo_comision»: sin salario ordinario. */
  payMode?: 'fijo' | 'salario_comision' | 'solo_comision' | null
}) {
  const ordinary =
    input.payMode === 'solo_comision' ? 0 : round2((input.monthlyBaseSalary / input.salaryDayDivisor) * input.days)
  const gross = round2(ordinary + input.commissions + input.extras + (input.bonus ?? 0))
  const deductions = round2(
    input.advanceDeduction + (input.loan ?? 0) + input.otherDeductions + (input.inss ?? 0) + (input.ir ?? 0),
  )
  return { ordinary, gross, deductions, net: round2(gross - deductions) }
}

/** Períodos rápidos de planilla para un mes (AAAA-MM). */
export function payrollPeriods(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const d = (day: number) => `${month}-${String(day).padStart(2, '0')}`
  return {
    mes: { start: d(1), end: d(last), label: 'Mes completo' },
    q1: { start: d(1), end: d(15), label: '1.ª quincena' },
    q2: { start: d(16), end: d(last), label: '2.ª quincena' },
  } as const
}

/** Semana de 7 días que empieza en la fecha indicada (AAAA-MM-DD). */
export function weekPeriod(start: string) {
  const end = new Date(Date.parse(start) + 6 * 86_400_000).toISOString().slice(0, 10)
  return { start, end, label: 'Semana' }
}

/** Lunes de la semana de la fecha. */
export function mondayOf(date: string) {
  const t = Date.parse(date)
  const weekday = new Date(t).getUTCDay() || 7
  return new Date(t - (weekday - 1) * 86_400_000).toISOString().slice(0, 10)
}
