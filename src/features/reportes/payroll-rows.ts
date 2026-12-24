import type { PayrollLine, PayrollRun } from '@/types/operations'

export type PayrollRow = PayrollLine & { run: string; pending: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Planillas cuyo período termina dentro de las fechas elegidas (las anuladas no cuentan). */
export function payrollRows(runs: PayrollRun[], from: string, to: string): PayrollRow[] {
  return runs
    .filter((r) => r.status === 'aprobada' && r.periodEnd >= from && r.periodEnd <= to)
    .flatMap((r) =>
      r.lines.map((l) => ({
        ...l,
        run: r.number,
        pending: r2(Math.max(0, Number(l.netAmount) - Number(l.paid))),
      })),
    )
}
