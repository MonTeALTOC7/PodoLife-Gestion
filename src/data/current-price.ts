import { clinicDateKey } from '@/lib/format'

/** Devuelve el precio vigente: el de mayor `valid_from` que no sea futuro. */
export function pickCurrentPrice<T extends { valid_from: string }>(
  prices: readonly T[] | null | undefined,
  read: (row: T) => string | number | null,
  today: string = clinicDateKey(),
): string | null {
  if (!prices?.length) return null
  let best: T | null = null
  for (const row of prices) {
    if (row.valid_from > today) continue
    if (!best || row.valid_from > best.valid_from) best = row
  }
  if (!best) return null
  const value = read(best)
  return value === null ? null : String(value)
}
