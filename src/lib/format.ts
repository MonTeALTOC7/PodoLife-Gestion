/** Formatos de la clínica: moneda NIO y zona horaria America/Managua. */
export const CLINIC_TIME_ZONE = 'America/Managua'
export const CLINIC_LOCALE = 'es-NI'

const currencyFormatter = new Intl.NumberFormat(CLINIC_LOCALE, {
  style: 'currency',
  currency: 'NIO',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** Formatea un importe NIO. Acepta number o string decimal (numeric de PostgreSQL). */
export function formatCurrency(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '—'
  return currencyFormatter.format(n)
}

export function formatPercent(fraction: number | string | null | undefined): string {
  if (fraction === null || fraction === undefined || fraction === '') return '—'
  const n = typeof fraction === 'number' ? fraction : Number(fraction)
  if (!Number.isFinite(n)) return '—'
  return new Intl.NumberFormat(CLINIC_LOCALE, { style: 'percent', maximumFractionDigits: 2 }).format(n)
}

/** Fecha civil (AAAA-MM-DD) en la zona horaria de la clínica. */
export function clinicDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/** Convierte AAAA-MM-DD en un Date al mediodía UTC (estable para cálculos de calendario). */
export function dateFromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  if (!y || !m || !d) throw new Error(`Fecha inválida: ${key}`)
  return new Date(Date.UTC(y, m - 1, d, 12))
}

export function addDays(key: string, days: number): string {
  const date = dateFromKey(key)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Lunes de la semana de la fecha indicada. */
export function startOfWeek(key: string): string {
  const day = dateFromKey(key).getUTCDay() // 0 = domingo
  return addDays(key, -((day + 6) % 7))
}

export function startOfMonth(key: string): string {
  return `${key.slice(0, 7)}-01`
}

export function endOfMonth(key: string): string {
  const date = dateFromKey(startOfMonth(key))
  date.setUTCMonth(date.getUTCMonth() + 1)
  date.setUTCDate(0)
  return date.toISOString().slice(0, 10)
}

export function addMonths(key: string, months: number): string {
  const date = dateFromKey(startOfMonth(key))
  date.setUTCMonth(date.getUTCMonth() + months)
  return date.toISOString().slice(0, 10)
}

export function formatDateKey(key: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(CLINIC_LOCALE, { timeZone: 'UTC', ...options }).format(dateFromKey(key))
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat(CLINIC_LOCALE, {
    timeZone: CLINIC_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d)
}

/** Saludo según la hora local de la clínica. */
export function greetingFor(date: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: CLINIC_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }).format(date),
  )
  if (hour < 12) return 'Buenos días'
  if (hour < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

/** Normaliza texto para búsquedas: minúsculas y sin acentos. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}
