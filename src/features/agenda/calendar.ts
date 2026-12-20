import { clinicInstant } from '@/lib/clinic-time'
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

/** Rango de instantes [from, to) que cubre la vista. */
export function viewRange(view: AgendaView, date: string): { from: string; to: string; days: string[] } {
  let first: string
  let count: number
  if (view === 'dia') {
    first = date
    count = 1
  } else if (view === 'semana') {
    first = startOfWeek(date)
    count = 7
  } else {
    const cells = monthCells(date)
    first = cells[0]!
    count = cells.length
  }
  const days = Array.from({ length: count }, (_, i) => addDays(first, i))
  return { from: clinicInstant(first, '00:00'), to: clinicInstant(addDays(first, count), '00:00'), days }
}

export interface Placed<T> {
  item: T
  lane: number
  lanes: number
}

/**
 * Distribuye eventos superpuestos en carriles (columnas) para que no se tapen.
 * Cada grupo de eventos encadenados comparte el número de carriles.
 */
export function layoutLanes<T>(items: readonly T[], start: (t: T) => number, end: (t: T) => number): Placed<T>[] {
  const sorted = [...items].sort((a, b) => start(a) - start(b) || end(b) - end(a))
  const out: Placed<T>[] = []
  let group: Placed<T>[] = []
  let laneEnds: number[] = []
  let groupEnd = -Infinity
  const flush = () => {
    for (const p of group) p.lanes = laneEnds.length
    out.push(...group)
    group = []
    laneEnds = []
  }
  for (const item of sorted) {
    const s = start(item)
    if (s >= groupEnd && group.length) flush()
    let lane = laneEnds.findIndex((e) => e <= s)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(end(item))
    } else laneEnds[lane] = end(item)
    group.push({ item, lane, lanes: 1 })
    groupEnd = Math.max(groupEnd === -Infinity ? s : groupEnd, end(item))
  }
  if (group.length) flush()
  return out
}

/** Redondea minutos al múltiplo de `step` inferior. */
export const floorTo = (minutes: number, step: number) => Math.floor(minutes / step) * step
