import { addDays, addMonths, endOfMonth, formatDateKey, startOfMonth, startOfWeek } from '@/lib/format'

export type AgendaView = 'dia' | 'semana' | 'mes'

export const VIEW_OPTIONS = [
  { value: 'dia', label: 'Día' },
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mes' },
] as const

/** Rango horario visible de la cuadrícula (no define la jornada laboral). */
export const VISIBLE_HOURS = Array.from({ length: 14 }, (_, i) => 7 + i)

export const isDateKey = (v: string | null): v is string =>
  !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

export function rangeLabel(view: AgendaView, date: string): string {
  if (view === 'dia') return formatDateKey(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (view === 'mes') return formatDateKey(date, { month: 'long', year: 'numeric' })
  const start = startOfWeek(date)
  const end = addDays(start, 6)
  return `${formatDateKey(start, { day: 'numeric', month: 'short' })} – ${formatDateKey(end, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

export function shiftDate(view: AgendaView, date: string, direction: 1 | -1): string {
  if (view === 'dia') return addDays(date, direction)
  if (view === 'semana') return addDays(date, 7 * direction)
  return addMonths(date, direction)
}

export function monthCells(date: string): string[] {
  const first = startOfWeek(startOfMonth(date))
  const last = endOfMonth(date)
  const cells: string[] = []
  for (let d = first; cells.length < 42 && (d <= last || cells.length % 7 !== 0); d = addDays(d, 1)) cells.push(d)
  return cells
}
