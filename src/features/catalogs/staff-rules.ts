import type { CommissionRule } from '@/types/domain'

/** Reglas de comisión que alcanzan a la persona hoy: las individuales y las generales. */
export function rulesForStaff(rules: readonly CommissionRule[], staffId: string, today: string) {
  return rules
    .filter(
      (r) =>
        r.isActive &&
        (r.staffId === null || r.staffId === staffId) &&
        r.validFrom <= today &&
        (r.validTo === null || r.validTo >= today),
    )
    .toSorted((a, b) => Number(b.staffId === staffId) - Number(a.staffId === staffId) || a.name.localeCompare(b.name))
}
