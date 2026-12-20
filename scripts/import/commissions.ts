/**
 * Evidencia de reglas de comisión en la fuente: fórmulas de columnas de comisión, etiquetas con
 * porcentaje («Comisión productos 20%») y celdas con formato de porcentaje junto a una etiqueta.
 * No se fija ningún porcentaje en el código: solo se informa lo que la fuente contiene.
 */
import type { Section, SheetMatrix } from './sections.ts'
import { cellRef, columnIndex, norm, text } from './text.ts'

export type CommissionTarget = 'producto' | 'equipo' | 'servicio' | 'desconocido'

export interface CommissionEvidence {
  target: CommissionTarget
  /** Servicio concreto cuando la fórmula se refiere a una sola columna de servicio. */
  serviceName?: string
  rate: number
  where: string
  how: 'fórmula' | 'etiqueta' | 'valor'
}

const PERCENT_TEXT = /(\d{1,2}(?:[.,]\d{1,3})?)\s*%/g

function targetFromText(value: string): CommissionTarget | null {
  const n = norm(value)
  if (/equipo/.test(n)) return 'equipo'
  if (/producto|articulo/.test(n)) return 'producto'
  if (/servicio|podologia|manicur|pedicur|masaj|esmalt|tratamiento/.test(n)) return 'servicio'
  return null
}

const roundRate = (r: number) => Math.round(r * 1e6) / 1e6

/** Fracción representada por una celda: 0.2, «20%» o «20 %». */
function fractionOf(value: unknown): number | null {
  if (typeof value === 'number') return value > 0 && value < 1 ? value : null
  if (typeof value === 'string') {
    const m = /^\s*(\d{1,2}(?:[.,]\d{1,3})?)\s*%\s*$/.exec(value)
    if (m) return Number(m[1]!.replace(',', '.')) / 100
  }
  return null
}

/** Divide una fórmula en términos de suma/resta de primer nivel. */
function splitTerms(formula: string): string[] {
  const terms: string[] = []
  let depth = 0
  let current = ''
  for (const ch of formula.replace(/^=/, '')) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if ((ch === '+' || ch === '-') && depth === 0) {
      if (current.trim()) terms.push(current)
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) terms.push(current)
  return terms
}

interface Ref {
  cols: number[]
  row?: number
}

function refsOf(term: string): Ref[] {
  const refs: Ref[] = []
  const cleaned = term.replace(/'[^']*'!\$?[A-Z]{1,3}\$?\d+(:\$?[A-Z]{1,3}\$?\d+)?|[A-Za-z_]+!\$?[A-Z]{1,3}\$?\d+/g, '')
  const re = /\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/g
  for (const m of cleaned.matchAll(re)) {
    const a = columnIndex(m[1]!)
    const b = m[3] ? columnIndex(m[3]) : a
    const cols: number[] = []
    for (let c = Math.min(a, b); c <= Math.max(a, b); c++) cols.push(c)
    refs.push({ cols, row: m[3] ? undefined : Number(m[2]) - 1 })
  }
  return refs
}

/** Tasas literales de un término: «20%», «0.2». */
function literalRates(term: string): number[] {
  const out: number[] = []
  const withoutRefs = term.replace(/\$?[A-Z]{1,3}\$?\d+/g, ' ')
  for (const m of withoutRefs.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) out.push(Number(m[1]) / 100)
  for (const m of withoutRefs.replace(/(\d+(?:\.\d+)?)\s*%/g, ' ').matchAll(/(?<![\d.])(0?\.\d+|0)(?![\d.])/g)) {
    const v = Number(m[1])
    if (v > 0 && v < 1) out.push(v)
  }
  return out.filter((r) => r > 0 && r < 1)
}

function columnFor(section: Section, index: number) {
  return section.columns[index]
}

/** Evidencia de comisiones en una hoja, a partir de sus secciones ya reconocidas. */
export function findCommissionEvidence(sheet: SheetMatrix, sections: Section[]): CommissionEvidence[] {
  const evidence: CommissionEvidence[] = []
  const seen = new Set<string>()
  const push = (e: CommissionEvidence) => {
    const id = `${e.where}|${e.target}|${e.serviceName ?? ''}|${e.rate}`
    if (seen.has(id)) return
    seen.add(id)
    evidence.push(e)
  }
  const where = (r: number, c: number) => `${sheet.name}!${cellRef(r, c)}`

  // 1) Etiquetas con porcentaje que mencionan comisión (encabezados o rótulos sueltos).
  sheet.rows.forEach((row, r) => {
    row?.forEach((cell, c) => {
      const label = text(cell)
      if (!label || !/comis/.test(norm(label))) return
      for (const m of label.matchAll(PERCENT_TEXT)) {
        push({
          target: targetFromText(label) ?? 'desconocido',
          rate: roundRate(Number(m[1]!.replace(',', '.')) / 100),
          where: where(r, c),
          how: 'etiqueta',
        })
      }
      // Valor con formato de porcentaje a la derecha de un rótulo de comisión.
      for (let k = c + 1; k <= c + 2; k++) {
        const fraction = typeof row[k] === 'string' ? fractionOf(row[k]) : null
        if (fraction !== null) {
          push({
            target: targetFromText(label) ?? 'desconocido',
            rate: roundRate(fraction),
            where: where(r, k),
            how: 'valor',
          })
          break
        }
        if (text(row[k])) break
      }
    })
  })

  // 2) Fórmulas en columnas de comisión.
  for (const section of sections) {
    for (const col of section.columns) {
      if (col.role.kind !== 'commission') continue
      const labelTarget = targetFromText(col.label)
      for (const r of section.dataRows) {
        const formula = sheet.formulas?.[r]?.[col.index]
        if (!formula) continue
        for (const term of splitTerms(formula)) {
          const refs = refsOf(term)
          const rates = literalRates(term)
          // Tasa en una celda referenciada (p. ej. $M$2 con 20%).
          const valueRefs: Ref[] = []
          for (const ref of refs) {
            if (ref.row === undefined || ref.cols.length !== 1) {
              valueRefs.push(ref)
              continue
            }
            const fraction = fractionOf(sheet.rows[ref.row]?.[ref.cols[0]!])
            if (fraction !== null) rates.push(fraction)
            else valueRefs.push(ref)
          }
          if (rates.length !== 1) continue
          const rate = roundRate(rates[0]!)
          let target: CommissionTarget = labelTarget ?? 'desconocido'
          let serviceName: string | undefined
          if (!labelTarget) {
            const roles = valueRefs.flatMap((ref) => ref.cols.map((c) => columnFor(section, c)?.role))
            const kinds = new Set(roles.map((x) => x?.kind))
            if (roles.length && [...kinds].every((k) => k === 'product' || k === 'productName')) target = 'producto'
            else if (roles.length && [...kinds].every((k) => k === 'service' || k === 'serviceName')) {
              target = 'servicio'
              const names = new Set(roles.map((x) => (x?.kind === 'service' ? x.name : '')))
              if (names.size === 1 && !names.has('')) serviceName = [...names][0]
            } else if (
              roles.length &&
              roles.every((x) => x?.kind === 'price') &&
              section.columns.some((c) => c.role.kind === 'productName') &&
              !section.columns.some((c) => c.role.kind === 'serviceName' || c.role.kind === 'service')
            ) {
              target = 'producto'
            }
          } else if (labelTarget === 'servicio') {
            const services = valueRefs
              .flatMap((ref) => ref.cols.map((c) => columnFor(section, c)?.role))
              .filter((x) => x?.kind === 'service')
            if (services.length === 1 && services[0]?.kind === 'service') serviceName = services[0].name
          }
          push({ target, serviceName, rate, where: where(r, col.index), how: 'fórmula' })
        }
      }
    }
  }
  return evidence
}
