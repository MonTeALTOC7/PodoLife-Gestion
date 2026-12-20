/** Utilidades de texto y números para leer la fuente aprobada sin suponer valores. */

export type Cell = string | number | boolean | Date | null

/** Minúsculas, sin acentos ni signos: «Crema de Sebo (920)» → «crema de sebo 920». */
export function norm(value: Cell | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value instanceof Date ? value.toISOString() : value)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .replace(/%/g, ' % ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Texto visible de una celda, con espacios normalizados. */
export function text(value: Cell | undefined): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).replace(/\s+/g, ' ').trim()
}

/** Número inequívoco de una celda (admite «C$ 1,250.00»); null si no es un número. */
export function toNumber(value: Cell | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const cleaned = value.replace(/c\$|nio|cordobas?/gi, '').replace(/\s/g, '')
  if (!/^-?\d{1,3}(,\d{3})*(\.\d+)?$|^-?\d+(\.\d+)?$/.test(cleaned)) return null
  return Number(cleaned.replace(/,/g, ''))
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Presentación del nombre: si la fuente lo escribe todo en mayúsculas («CREMA DE SEBO»), se guarda
 * como «Crema de sebo». No se corrigen acentos ni se cambia el contenido. Es editable en la aplicación.
 */
export function displayName(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  const letters = clean.replace(/[^\p{L}]/gu, '')
  if (letters.length > 3 && letters === letters.toUpperCase()) {
    const lower = clean.toLocaleLowerCase('es')
    return lower.charAt(0).toLocaleUpperCase('es') + lower.slice(1)
  }
  return clean
}

/** Nombre propio de persona: «ANA DE LA PAZ» → «Ana de la Paz». Respeta nombres ya escritos con mayúsculas y minúsculas. */
export function personName(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  const letters = clean.replace(/[^\p{L}]/gu, '')
  if (letters !== letters.toUpperCase() && letters !== letters.toLowerCase()) return clean
  return clean
    .toLocaleLowerCase('es')
    .split(' ')
    .map((w, i) =>
      i > 0 && PARTICLES.has(w)
        ? w
        : w.replace(/(^|[-'’])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toLocaleUpperCase('es')),
    )
    .join(' ')
}

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e'])

const STOPWORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'y', 'en', 'por', 'a', 'al'])

/**
 * Variantes ortográficas documentadas en la fuente aprobada (solo para comparar, nunca para renombrar):
 * «Acrema sebo» y «Crema cebo» se refieren a la misma crema de sebo.
 */
const SPELLING: Record<string, string> = { acrema: 'crema', cebo: 'sebo' }

/** Palabras significativas, en singular simple, para comparar nombres. */
export function tokens(value: Cell | undefined): string[] {
  return norm(value)
    .split(' ')
    .filter((t) => t && t !== '%' && !STOPWORDS.has(t) && !/^\d+$/.test(t))
    .map((t) => SPELLING[t] ?? t)
    .map((t) => (t.length > 4 && t.endsWith('s') ? t.slice(0, -1) : t))
}

export const isTotalLabel = (value: Cell | undefined) =>
  /^(total|totales|subtotal|sub total|suma|gran total)\b/.test(norm(value))

/** Letra de columna de Excel (0 → A). */
export function columnLetter(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

/** Índice de columna desde su letra (A → 0). */
export function columnIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export const cellRef = (row: number, col: number) => `${columnLetter(col)}${row + 1}`
