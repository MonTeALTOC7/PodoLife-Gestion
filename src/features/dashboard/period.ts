import { addDays, endOfMonth, startOfMonth, startOfWeek } from '@/lib/format'

export type Period = 'hoy' | 'semana' | 'mes'

export function periodRange(period: Period, today: string): { from: string; to: string } {
  if (period === 'hoy') return { from: today, to: today }
  if (period === 'semana') {
    const from = startOfWeek(today)
    return { from, to: addDays(from, 6) }
  }
  return { from: startOfMonth(today), to: endOfMonth(today) }
}
