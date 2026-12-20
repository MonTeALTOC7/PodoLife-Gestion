/**
 * Hora civil de la clínica (America/Managua, UTC−06:00 sin horario de verano desde 2006).
 * La base de datos guarda instantes (timestamptz) y valida con la misma zona: estas funciones
 * convierten entre instantes ISO y fecha/hora local sin depender de la zona del dispositivo.
 */
export const CLINIC_UTC_OFFSET_MINUTES = -6 * 60

const pad = (n: number) => String(n).padStart(2, '0')

/** "HH:MM" o "HH:MM:SS" → minutos desde la medianoche. */
export function timeToMinutes(time: string): number {
  const [h, m, s] = time.split(':').map(Number)
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m))
    throw new Error(`Hora inválida: ${time}`)
  const total = h * 60 + m + (s ? s / 60 : 0)
  // 23:59:59 representa el fin del día.
  return total >= 1439.9 ? 1440 : total
}

/** Minutos desde la medianoche → "HH:MM" (1440 → "24:00"). */
export function minutesToTime(minutes: number): string {
  const m = Math.round(minutes)
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
}

/** Instante ISO (UTC) de una fecha y hora locales de la clínica. */
export function clinicInstant(dateKey: string, time: string): string {
  const minutes = timeToMinutes(time)
  const [y, mo, d] = dateKey.split('-').map(Number)
  if (!y || !mo || !d) throw new Error(`Fecha inválida: ${dateKey}`)
  const utc = Date.UTC(y, mo - 1, d, 0, 0) + (minutes - CLINIC_UTC_OFFSET_MINUTES) * 60_000
  return new Date(utc).toISOString()
}

export interface ClinicParts {
  dateKey: string
  /** Minutos desde la medianoche local. */
  minutes: number
  /** Día ISO: 1 = lunes … 7 = domingo. */
  weekday: number
}

/** Fecha, minutos y día de la semana locales de un instante. */
export function clinicParts(iso: string | Date): ClinicParts {
  const ms = (typeof iso === 'string' ? new Date(iso) : iso).getTime() + CLINIC_UTC_OFFSET_MINUTES * 60_000
  const local = new Date(ms)
  const dateKey = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60
  const weekday = ((local.getUTCDay() + 6) % 7) + 1
  return { dateKey, minutes, weekday }
}

/** Día ISO (1 = lunes) de una fecha AAAA-MM-DD. */
export function weekdayOfKey(dateKey: string): number {
  return clinicParts(clinicInstant(dateKey, '12:00')).weekday
}

/** "HH:MM" local de un instante. */
export function clinicTime(iso: string): string {
  return minutesToTime(Math.floor(clinicParts(iso).minutes))
}

export function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()
}

export function durationMinutes(startsAt: string, endsAt: string): number {
  return Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000)
}

/** Intervalos semiabiertos [a, b) se solapan. */
export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd
}

export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
}
