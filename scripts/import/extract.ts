/**
 * Extrae catálogos de la fuente aprobada (Excel histórico) a un documento normalizado.
 *
 * Estructura de la fuente (docs/PLAN_MAESTRO.md y revisión del propietario):
 * - PRODUCTOS VENTA: catálogo de productos comerciales.
 * - INVENTARIO PODOLOGIA: catálogo de insumos clínicos (sin existencias).
 * - PLANILLA: «Nombre del Empleado» y «Monto de Salario Mensual» (más columnas de cálculo).
 * - CITAS JUNIO: secciones repetidas; importes de servicios en columnas distintas y precios de productos.
 * - CONTROL DE GASTOS: solo referencia para diseñar el módulo de gastos (no se carga).
 *
 * Principios:
 * - Solo catálogos. Nunca citas, pacientes, cobros, ventas, gastos, pagos, saldos ni planillas históricas.
 *   Las columnas de pacientes no se leen.
 * - No inventar: un precio, salario o porcentaje se toma solo si la fuente lo muestra de forma única.
 *   Ausencias y contradicciones quedan como campos pendientes («review_flags») editables en la aplicación.
 */
import { findCommissionEvidence, type CommissionEvidence } from './commissions.ts'
import { emptyPayload, stableKey, type ImportPayload, type ReviewFlag } from './payload.ts'
import {
  describeRole,
  findSections,
  matchProduct,
  type ColumnRole,
  type ProductRef,
  type Section,
  type SheetMatrix,
} from './sections.ts'
import { cellRef, displayName, isTotalLabel, norm, personName, round2, text, toNumber, tokens } from './text.ts'

export type { SheetMatrix } from './sections.ts'
export type { Cell } from './text.ts'
export { norm, toNumber } from './text.ts'

export interface Issue {
  severity: 'error' | 'warning' | 'info'
  sheet: string
  message: string
}

export interface ExtractOptions {
  sourceName: string
  checksum: string
  /** Fecha de vigencia de precios, salarios y reglas cargados (AAAA-MM-DD). */
  validFrom: string
  /** Divisor diario de salario si la fuente no lo muestra en sus fórmulas (el plan documenta 30). */
  salaryDayDivisor: number
}

export interface SheetDiagnostic {
  sheet: string
  sections: { headerRow: number; dataRows: number; columns: { ref: string; label: string; role: string }[] }[]
}

export interface Diagnostics {
  sheets: SheetDiagnostic[]
  commissionEvidence: CommissionEvidence[]
  priceObservations: { product: string; value: number; where: string }[]
  expenseHeaders: string[]
}

export interface ExtractResult {
  payload: ImportPayload
  issues: Issue[]
  diagnostics: Diagnostics
}

export const SHEETS = {
  products: 'PRODUCTOS VENTA',
  supplies: 'INVENTARIO PODOLOGIA',
  payroll: 'PLANILLA',
  appointments: 'CITAS JUNIO',
  expenses: 'CONTROL DE GASTOS',
} as const

const UNIT_ALIASES: Record<string, string> = {
  unidad: 'unidad',
  unidades: 'unidad',
  und: 'unidad',
  u: 'unidad',
  par: 'par',
  pares: 'par',
  caja: 'caja',
  cajas: 'caja',
  paquete: 'paquete',
  paquetes: 'paquete',
  frasco: 'frasco',
  frascos: 'frasco',
  rollo: 'rollo',
  rollos: 'rollo',
  litro: 'litro',
  litros: 'litro',
  lt: 'litro',
  l: 'litro',
  ml: 'mililitro',
  mililitro: 'mililitro',
  mililitros: 'mililitro',
  g: 'gramo',
  gr: 'gramo',
  gramo: 'gramo',
  gramos: 'gramo',
}

const TECHNICIAN_ROLE = /podolog|tecnic|manicur|pedicur|masaj|esteticist/
const NOT_A_NAME = /firma|elaborad|autorizad|revisad|recibid|aprobad|observaci|nota\b/
const SERVICE_NAME =
  /podologia|quiropod|manicur|pedicur|esmalt|\bgel\b|acrilic|masaj|una encarnada|unas encarnadas|onicocript|onicomic|hongo|callo|heloma|hiperqueratos|papiloma|verruga|reflexolog|\bspa\b|limpieza|consulta|curacion|evaluacion|ortesis|ortonixia|plantilla|corte de una/

function findSheet(sheets: SheetMatrix[], name: string): SheetMatrix | undefined {
  return sheets.find((s) => norm(s.name) === norm(name))
}

const columnsOf = (section: Section, kind: ColumnRole['kind']) => section.columns.filter((c) => c.role.kind === kind)

function isNameLike(value: string): boolean {
  return /\p{L}{2,}/u.test(value) && toNumber(value) === null && !isTotalLabel(value)
}

/** Clave de una incidencia pendiente de revisión. */
function flagKey(entityKey: string | null, field: string): string {
  const base = (entityKey ?? 'general:fuente').replace(':', '-')
  return `review:${`${base}-${field.replace(/_/g, '-')}`.slice(0, 80)}`
}

class Extraction {
  readonly payload: ImportPayload
  readonly issues: Issue[] = []
  readonly diagnostics: Diagnostics = {
    sheets: [],
    commissionEvidence: [],
    priceObservations: [],
    expenseHeaders: [],
  }
  private products: ProductRef[] = []
  private priceObs = new Map<string, { value: number; where: string }[]>()
  private priceCells = new Set<string>()

  private readonly sheets: SheetMatrix[]
  private readonly o: ExtractOptions

  constructor(sheets: SheetMatrix[], o: ExtractOptions) {
    this.sheets = sheets
    this.o = o
    this.payload = emptyPayload(o.sourceName, o.checksum)
  }

  issue(severity: Issue['severity'], sheet: string, message: string) {
    this.issues.push({ severity, sheet, message })
  }

  flag(flag: Omit<ReviewFlag, 'source_key'>) {
    const source_key = flagKey(flag.entity_key, flag.field)
    if (this.payload.review_flags.some((f) => f.source_key === source_key)) return
    this.payload.review_flags.push({ source_key, ...flag, message: flag.message.slice(0, 500) })
  }

  private diagnose(sheet: SheetMatrix, sections: Section[]) {
    this.diagnostics.sheets.push({
      sheet: sheet.name,
      sections: sections.map((s) => ({
        headerRow: s.headerRow + 1,
        dataRows: s.dataRows.length,
        columns: s.columns
          .filter((c) => c.role.kind !== 'empty')
          .map((c) => ({ ref: cellRef(s.headerRow, c.index), label: c.label, role: describeRole(c.role) })),
      })),
    })
  }

  run(): ExtractResult {
    const known = new Set(Object.values(SHEETS).map(norm))
    for (const s of this.sheets) {
      if (!known.has(norm(s.name))) this.issue('info', s.name, 'Hoja no reconocida: se ignora.')
    }
    for (const name of Object.values(SHEETS)) {
      if (!findSheet(this.sheets, name)) this.issue('warning', name, 'Hoja esperada no encontrada.')
    }

    this.extractProducts(findSheet(this.sheets, SHEETS.products))
    this.extractSupplies(findSheet(this.sheets, SHEETS.supplies))
    const appointments = findSheet(this.sheets, SHEETS.appointments)
    const appointmentSections = appointments ? findSections(appointments, 'appointments', this.products) : []
    if (appointments) this.diagnose(appointments, appointmentSections)
    const technicians = appointments ? this.technicianNames(appointments, appointmentSections) : null
    this.extractStaff(findSheet(this.sheets, SHEETS.payroll), technicians)
    if (appointments) {
      this.extractServices(appointments, appointmentSections)
      this.collectProductPrices(appointments, appointmentSections)
      this.diagnostics.commissionEvidence.push(...findCommissionEvidence(appointments, appointmentSections))
    }
    this.resolveProductPrices()
    this.resolveCommissions()
    this.describeExpenses(findSheet(this.sheets, SHEETS.expenses))
    return { payload: this.payload, issues: this.issues, diagnostics: this.diagnostics }
  }

  // ── Productos comerciales ────────────────────────────────────────────────
  private extractProducts(sheet: SheetMatrix | undefined) {
    if (!sheet) return
    const sections = findSections(sheet, 'products')
    this.diagnose(sheet, sections)
    const withName = sections.filter((s) => columnsOf(s, 'productName').length > 0)
    if (!withName.length) {
      this.issue('error', sheet.name, 'No se encontró la columna de nombre de producto.')
      return
    }
    for (const section of withName) {
      const nameCol = columnsOf(section, 'productName')[0]!
      const priceCol = columnsOf(section, 'price')[0]
      for (const r of section.dataRows) {
        const raw = text(sheet.rows[r]?.[nameCol.index])
        if (!isNameLike(raw)) continue
        const key = stableKey('item', raw)
        if (!this.payload.items.some((i) => i.source_key === key)) {
          this.payload.items.push({ source_key: key, sku: null, name: displayName(raw), kind: 'producto' })
          this.products.push({ key, name: displayName(raw), tokens: tokens(raw) })
        }
        if (priceCol) this.observePrice(sheet, key, r, priceCol.index)
      }
    }
    if (!sections.some((s) => columnsOf(s, 'price').length)) {
      this.issue('info', sheet.name, 'Sin columna de precio en el catálogo: los precios se buscan en CITAS JUNIO.')
    }
  }

  private observePrice(sheet: SheetMatrix, productKey: string, r: number, c: number) {
    const id = `${sheet.name}!${r}:${c}`
    if (this.priceCells.has(id)) return
    const value = toNumber(sheet.rows[r]?.[c] ?? null)
    if (value === null || value <= 0) return
    this.priceCells.add(id)
    const list = this.priceObs.get(productKey) ?? []
    list.push({ value: round2(value), where: `${sheet.name}!${cellRef(r, c)}` })
    this.priceObs.set(productKey, list)
  }

  // ── Insumos clínicos ─────────────────────────────────────────────────────
  private extractSupplies(sheet: SheetMatrix | undefined) {
    if (!sheet) return
    const sections = findSections(sheet, 'supplies')
    this.diagnose(sheet, sections)
    const withName = sections.filter((s) => columnsOf(s, 'supplyName').length > 0)
    if (!withName.length) {
      this.issue('error', sheet.name, 'No se encontró la columna de nombre del insumo.')
      return
    }
    for (const section of withName) {
      const nameCol = columnsOf(section, 'supplyName')[0]!
      const unitCol = columnsOf(section, 'unit')[0]
      for (const r of section.dataRows) {
        const raw = text(sheet.rows[r]?.[nameCol.index])
        if (!isNameLike(raw)) continue
        const key = stableKey('item', `suministro ${raw}`)
        if (this.payload.items.some((i) => i.source_key === key)) continue
        const rawUnit = unitCol ? norm(sheet.rows[r]?.[unitCol.index]) : ''
        const unit = UNIT_ALIASES[rawUnit]
        if (rawUnit && !unit) {
          this.issue('info', sheet.name, `«${raw}»: unidad «${rawUnit}» no reconocida; se usa «unidad» (editable).`)
        }
        this.payload.items.push({
          source_key: key,
          name: displayName(raw),
          kind: 'suministro',
          unit_code: unit ?? 'unidad',
        })
      }
    }
    this.issue('info', sheet.name, 'Existencias: no se cargan saldos; la existencia inicial se registra por conteo.')
  }

  // ── Personal y base salarial ─────────────────────────────────────────────
  private technicianNames(sheet: SheetMatrix, sections: Section[]): string[][] | null {
    const values: string[][] = []
    let hasColumn = false
    for (const section of sections) {
      for (const col of section.columns) {
        if (col.role.kind !== 'meta' || col.role.tag !== 'tecnico') continue
        hasColumn = true
        for (const r of section.dataRows) {
          const t = tokens(sheet.rows[r]?.[col.index])
          if (t.length) values.push(t)
        }
      }
    }
    return hasColumn ? values : null
  }

  private extractStaff(sheet: SheetMatrix | undefined, technicians: string[][] | null) {
    if (!sheet) return
    const sections = findSections(sheet, 'payroll')
    this.diagnose(sheet, sections)
    const withName = sections.filter((s) => columnsOf(s, 'staffName').length > 0)
    if (!withName.length) {
      this.issue('error', sheet.name, 'No se encontró la columna «Nombre del Empleado».')
      return
    }
    if (!withName.some((s) => columnsOf(s, 'salary').length)) {
      this.issue('warning', sheet.name, 'No se encontró la columna «Monto de Salario Mensual».')
    }
    const salaries = new Map<string, Set<number>>()
    const roles = new Map<string, string | null>()
    const divisors = new Map<number, string[]>()
    for (const section of withName) {
      const nameCol = columnsOf(section, 'staffName')[0]!
      const salaryCol = columnsOf(section, 'salary')[0]
      const roleCol = columnsOf(section, 'role')[0]
      const dailyCol = columnsOf(section, 'dailySalary')[0]
      let previous: number | null = null
      for (const r of section.dataRows) {
        // La lista de empleados es un bloque continuo: termina en la fila de totales o en la primera
        // fila vacía (debajo suele haber totales, notas o firmas).
        if (previous !== null && r > previous + 1) break
        if (isTotalLabel(sheet.rows[r]?.[nameCol.index]) || (sheet.rows[r] ?? []).some((c) => isTotalLabel(c))) break
        const raw = text(sheet.rows[r]?.[nameCol.index])
        if (!isNameLike(raw) || NOT_A_NAME.test(norm(raw))) continue
        previous = r
        const key = stableKey('staff', raw)
        if (!this.payload.staff_members.some((s) => s.source_key === key)) {
          this.payload.staff_members.push({
            source_key: key,
            full_name: personName(raw),
            role_title: null,
            is_technician: false,
          })
        }
        if (roleCol && !roles.get(key)) roles.set(key, text(sheet.rows[r]?.[roleCol.index]) || null)
        const set = salaries.get(key) ?? new Set<number>()
        const monthly = salaryCol ? toNumber(sheet.rows[r]?.[salaryCol.index] ?? null) : null
        if (monthly !== null && monthly > 0) set.add(round2(monthly))
        salaries.set(key, set)
        if (dailyCol) {
          const where = `${sheet.name}!${cellRef(r, dailyCol.index)}`
          const formula = sheet.formulas?.[r]?.[dailyCol.index]
          const m = formula ? /\/\s*(\d{2})\b/.exec(formula) : null
          const daily = toNumber(sheet.rows[r]?.[dailyCol.index] ?? null)
          let divisor: number | null = m ? Number(m[1]) : null
          if (divisor === null && monthly && daily && daily > 0) {
            const ratio = monthly / daily
            if (Math.abs(ratio - Math.round(ratio)) < 0.01) divisor = Math.round(ratio)
          }
          if (divisor !== null && divisor >= 1 && divisor <= 31)
            divisors.set(divisor, [...(divisors.get(divisor) ?? []), where])
        }
      }
    }

    let divisor = this.o.salaryDayDivisor
    if (divisors.size === 1) {
      const [value, where] = [...divisors.entries()][0]!
      divisor = value
      this.issue(
        'info',
        sheet.name,
        `Divisor diario ${value} verificado en la fuente (${where.slice(0, 3).join(', ')}).`,
      )
    } else {
      this.flag({
        entity: 'general',
        entity_key: null,
        field: 'salary_day_divisor',
        reason: divisors.size > 1 ? 'conflicto' : 'ausente',
        message:
          divisors.size > 1
            ? `La fuente usa divisores distintos (${[...divisors.keys()].join(', ')}). Se aplicó ${divisor}; confirmar.`
            : `No se encontró el divisor diario en fórmulas de la planilla. Se aplicó ${divisor} (documentado en el plan); confirmar.`,
        observed: [...divisors.keys()],
      })
    }

    for (const member of this.payload.staff_members) {
      const role = roles.get(member.source_key) ?? null
      member.role_title = role ? displayName(role).slice(0, 80) : null
      const evidence = this.technicianEvidence(member.full_name, technicians)
      if (role) member.is_technician = TECHNICIAN_ROLE.test(norm(role))
      else member.is_technician = evidence === true
      if (!role) {
        this.flag({
          entity: 'staff',
          entity_key: member.source_key,
          field: 'is_technician',
          reason: 'inferido',
          message:
            evidence === true
              ? 'Marcado como técnico porque figura como quien atiende en CITAS JUNIO. Confirmar.'
              : evidence === false
                ? 'No figura como quien atiende en CITAS JUNIO: no se marcó como técnico. Confirmar.'
                : 'La fuente no indica cargo: confirmar si atiende pacientes.',
          observed: [],
        })
      }
      const set = [...(salaries.get(member.source_key) ?? [])].sort((a, b) => a - b)
      const salary = set.length === 1 ? set[0]! : null
      if (set.length !== 1) {
        this.flag({
          entity: 'staff',
          entity_key: member.source_key,
          field: 'monthly_base_salary',
          reason: set.length > 1 ? 'conflicto' : 'ausente',
          message:
            set.length > 1
              ? `Salarios mensuales distintos en la fuente (${set.join(' / ')}). Base salarial pendiente.`
              : 'Sin monto de salario mensual en la fuente. Base salarial pendiente.',
          observed: set,
        })
      }
      this.payload.staff_compensation.push({
        source_key: `comp:${member.source_key.slice(6)}`,
        staff_key: member.source_key,
        valid_from: this.o.validFrom,
        monthly_base_salary: salary,
        salary_day_divisor: divisor,
      })
    }
    this.diagnostics.commissionEvidence.push(...findCommissionEvidence(sheet, sections))
  }

  /** true/false si hay columna de quien atiende; null si la fuente no lo registra. */
  private technicianEvidence(fullName: string, technicians: string[][] | null): boolean | null {
    if (!technicians) return null
    const own = tokens(fullName)
    const first = own[0]
    if (!first) return false
    const firstIsUnique = this.payload.staff_members.filter((s) => tokens(s.full_name)[0] === first).length === 1
    return technicians.some((t) => own.every((w) => t.includes(w)) || (firstIsUnique && t.includes(first)))
  }

  // ── Servicios ────────────────────────────────────────────────────────────
  private extractServices(sheet: SheetMatrix, sections: Section[]) {
    const observed = new Map<string, { name: string; amounts: number[] }>()
    const unrecognized = new Map<string, number>()
    const add = (name: string, amount: number | null) => {
      const shown = displayName(name)
      const key = stableKey('srv', shown)
      const entry = observed.get(key) ?? { name: shown, amounts: [] }
      if (amount !== null && amount > 0) entry.amounts.push(round2(amount))
      observed.set(key, entry)
    }
    for (const section of sections) {
      for (const col of section.columns) {
        if (col.role.kind !== 'service') continue
        let count = 0
        for (const r of section.dataRows) {
          const amount = toNumber(sheet.rows[r]?.[col.index] ?? null)
          if (amount !== null && amount > 0) {
            add(col.role.name, amount)
            count++
          }
        }
        if (!count) add(col.role.name, null)
      }
      const nameCol = columnsOf(section, 'serviceName')[0]
      if (nameCol) {
        const prices = columnsOf(section, 'price')
        const priceCol = prices.length === 1 && !columnsOf(section, 'productName').length ? prices[0] : undefined
        for (const r of section.dataRows) {
          const raw = text(sheet.rows[r]?.[nameCol.index])
          if (!isNameLike(raw)) continue
          const parts = raw.split(/\s*(?:\+|,)\s*/).filter(Boolean)
          const amount = priceCol && parts.length === 1 ? toNumber(sheet.rows[r]?.[priceCol.index] ?? null) : null
          for (const part of parts) {
            if (SERVICE_NAME.test(norm(part))) add(part, amount)
            else unrecognized.set(displayName(part), (unrecognized.get(displayName(part)) ?? 0) + 1)
          }
        }
      }
    }
    if (!observed.size) {
      this.issue('error', sheet.name, 'No se identificaron columnas ni nombres de servicios.')
      return
    }
    for (const [key, entry] of observed) {
      this.payload.services.push({ source_key: key, name: entry.name, category_key: null, duration_minutes: null })
      const distinct = [...new Set(entry.amounts)].sort((a, b) => a - b)
      this.flag({
        entity: 'service',
        entity_key: key,
        field: 'price',
        reason: distinct.length ? 'observado' : 'ausente',
        message: distinct.length
          ? `Tarifa pendiente. Importes observados en la fuente: ${distinct.join(' / ')} (${entry.amounts.length} registro(s)); no se asumen como tarifa.`
          : 'Tarifa pendiente: la fuente no muestra importes para este servicio.',
        observed: distinct.slice(0, 50),
      })
      this.flag({
        entity: 'service',
        entity_key: key,
        field: 'duration_minutes',
        reason: 'ausente',
        message: 'Duración pendiente: la fuente no la registra. Se exigirá al habilitar la agenda.',
        observed: [],
      })
    }
    if (unrecognized.size) {
      const list = [...unrecognized.entries()].slice(0, 10).map(([n, c]) => `${n} (${c})`)
      this.issue('warning', sheet.name, `Textos de servicio no reconocidos, no cargados: ${list.join('; ')}.`)
    }
    this.issue('info', sheet.name, 'Citas, pacientes y cobros históricos: no se cargan.')
  }

  // ── Precios de productos ─────────────────────────────────────────────────
  private collectProductPrices(sheet: SheetMatrix, sections: Section[]) {
    const roleAt = new Map<number, Section>()
    for (const s of sections) for (const r of s.dataRows) roleAt.set(r, s)
    const headerRows = new Set(sections.map((s) => s.headerRow))

    for (const section of sections) {
      // a) Columnas cuyo encabezado es un producto del catálogo.
      for (const col of section.columns) {
        if (col.role.kind !== 'product') continue
        for (const r of section.dataRows) this.observePrice(sheet, col.role.productKey, r, col.index)
      }
      // b) Columna «Producto» con su columna de precio.
      const nameCol = columnsOf(section, 'productName')[0]
      if (nameCol) {
        const prices = columnsOf(section, 'price')
        const labelled = prices.filter((p) => /producto/.test(norm(p.label)))
        const right = prices.filter((p) => p.index > nameCol.index).sort((a, b) => a.index - b.index)
        const priceCol = labelled[0] ?? right[0] ?? (prices.length === 1 ? prices[0] : undefined)
        if (priceCol) {
          for (const r of section.dataRows) {
            const product = matchProduct(sheet.rows[r]?.[nameCol.index], this.products)
            if (product) this.observePrice(sheet, product.key, r, priceCol.index)
          }
        }
      }
    }

    // c) Listas sueltas «producto | precio» (fuera de columnas de servicio o de datos personales).
    const allowedName = (role: ColumnRole | undefined) =>
      !role || role.kind === 'empty' || role.kind === 'unknown' || role.kind === 'productName'
    const allowedPrice = (role: ColumnRole | undefined) =>
      !role || role.kind === 'empty' || role.kind === 'unknown' || role.kind === 'price'
    sheet.rows.forEach((row, r) => {
      if (!row || headerRows.has(r)) return
      const section = roleAt.get(r)
      row.forEach((cell, c) => {
        if (typeof cell !== 'string' || !allowedName(section?.columns[c]?.role)) return
        const product = matchProduct(cell, this.products)
        if (!product) return
        for (let k = c + 1; k <= c + 3; k++) {
          if (!text(row[k])) continue
          if (allowedPrice(section?.columns[k]?.role)) this.observePrice(sheet, product.key, r, k)
          break
        }
      })
    })
  }

  private resolveProductPrices() {
    for (const product of this.products) {
      const obs = this.priceObs.get(product.key) ?? []
      this.diagnostics.priceObservations.push(...obs.map((o) => ({ product: product.name, ...o })))
      const distinct = [...new Set(obs.map((o) => o.value))].sort((a, b) => a - b)
      if (distinct.length === 1) {
        this.payload.item_prices.push({
          source_key: `iprice:${product.key.slice(5)}`,
          item_key: product.key,
          valid_from: this.o.validFrom,
          sale_price: distinct[0]!,
          notes: `Fuente: ${obs
            .slice(0, 3)
            .map((o) => o.where)
            .join(', ')}${obs.length > 3 ? '…' : ''}`.slice(0, 500),
        })
        continue
      }
      this.flag({
        entity: 'item',
        entity_key: product.key,
        field: 'sale_price',
        reason: distinct.length > 1 ? 'conflicto' : 'ausente',
        message:
          distinct.length > 1
            ? `Precios contradictorios en la fuente (${distinct.join(' / ')}). Precio pendiente de confirmar.`
            : 'Sin precio en la fuente. Precio pendiente.',
        observed: distinct,
      })
    }
  }

  // ── Reglas de comisión ───────────────────────────────────────────────────
  private resolveCommissions() {
    const evidence = this.diagnostics.commissionEvidence
    const groups = new Map<string, CommissionEvidence[]>()
    for (const e of evidence) {
      const id = e.target === 'servicio' && e.serviceName ? `servicio:${e.serviceName}` : e.target
      groups.set(id, [...(groups.get(id) ?? []), e])
    }
    const labels: Record<string, string> = {
      producto: 'Comisión por venta de productos',
      equipo: 'Comisión de equipo',
      servicio: 'Comisión por servicios',
    }
    for (const [id, list] of groups) {
      const rates = [...new Set(list.map((e) => e.rate))].sort((a, b) => a - b)
      const percents = rates.map((r) => `${round2(r * 100)} %`).join(' / ')
      const where = list
        .slice(0, 3)
        .map((e) => `${e.where} (${e.how})`)
        .join(', ')
      const [target, serviceName] = id.split(/:(.*)/s) as [string, string | undefined]
      if (target === 'desconocido') {
        this.flag({
          entity: 'commission',
          entity_key: null,
          field: 'commission_unclassified',
          reason: 'variable',
          message: `Comisiones sin destino identificable (${percents}) en ${where}. No se cargaron.`,
          observed: rates,
        })
        continue
      }
      const serviceKey = serviceName ? stableKey('srv', displayName(serviceName)) : null
      const ruleKey = serviceKey ? `rule:servicio-${serviceKey.slice(4)}`.slice(0, 85) : `rule:${target}`
      const explicit = list.some((e) => e.how !== 'fórmula')
      if (rates.length === 1 && !explicit && list.length < 2) {
        this.flag({
          entity: 'commission',
          entity_key: ruleKey,
          field: 'rate',
          reason: 'observado',
          message: `${serviceName ? `Comisión — ${displayName(serviceName)}` : labels[target]}: ${percents} observado una sola vez (${where}). Insuficiente para verificar una regla; confirmar.`,
          observed: rates,
        })
      } else if (rates.length === 1) {
        this.payload.commission_rules.push({
          source_key: ruleKey,
          name: (serviceName ? `Comisión — ${displayName(serviceName)}` : labels[target]!).slice(0, 120),
          applies_to: target as 'producto' | 'equipo' | 'servicio',
          rate: rates[0]!,
          service_key: serviceKey,
          valid_from: this.o.validFrom,
          notes: `Verificada en la fuente: ${where}${list.length > 3 ? ` y ${list.length - 3} más` : ''}.`.slice(
            0,
            500,
          ),
        })
      } else {
        this.flag({
          entity: 'commission',
          entity_key: ruleKey,
          field: 'rate',
          reason: target === 'servicio' ? 'variable' : 'conflicto',
          message: `${serviceName ? `Comisión — ${displayName(serviceName)}` : labels[target]}: porcentajes distintos en la fuente (${percents}). No se cargó una regla única; definir en Configuración.`,
          observed: rates,
        })
      }
    }
    for (const target of ['servicio', 'producto', 'equipo']) {
      const present = [...groups.keys()].some((k) => k === target || k.startsWith(`${target}:`))
      if (!present) {
        this.flag({
          entity: 'commission',
          entity_key: `rule:${target}`,
          field: 'rate',
          reason: 'ausente',
          message: `${labels[target]}: la fuente no contiene un porcentaje verificable. Definir en Configuración.`,
          observed: [],
        })
      }
    }
  }

  private describeExpenses(sheet: SheetMatrix | undefined) {
    if (!sheet) return
    const header = sheet.rows.find(
      (row) => (row ?? []).filter((c) => typeof c === 'string' && isNameLike(c)).length >= 3,
    )
    this.diagnostics.expenseHeaders = (header ?? []).map((c) => text(c)).filter(Boolean)
    this.issue(
      'info',
      sheet.name,
      'Gastos históricos: no se cargan. La hoja se usa como referencia del módulo de gastos.',
    )
  }
}

export function extractCatalog(sheets: SheetMatrix[], options: ExtractOptions): ExtractResult {
  return new Extraction(sheets, options).run()
}
