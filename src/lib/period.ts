import { addDays, clinicDateKey, endOfMonth, startOfMonth, startOfWeek } from '@/lib/format'

export type PeriodPreset = 'hoy' | 'semana' | 'mes' | 'personalizado'

export interface PeriodValue {
  preset: PeriodPreset
  from: string
  to: string
}

/** Rango (inclusivo, fechas de la clínica) de un período predefinido. */
export function presetRange(preset: Exclude<PeriodPreset, 'personalizado'>, today = clinicDateKey()) {
  if (preset === 'hoy') return { from: today, to: today }
  if (preset === 'semana') {
    const from = startOfWeek(today)
    return { from, to: addDays(from, 6) }
  }
  return { from: startOfMonth(today), to: endOfMonth(today) }
}

export function initialPeriod(preset: Exclude<PeriodPreset, 'personalizado'> = 'hoy'): PeriodValue {
  return { preset, ...presetRange(preset) }
}
