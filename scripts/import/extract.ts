/**
 * Extrae catálogos de la fuente aprobada (Excel histórico) a un documento normalizado.
 *
 * Principios (docs/PLAN_MAESTRO.md):
 * - Solo catálogos: productos, suministros, servicios, personal y salarios.
 *   Nunca citas, pacientes, cobros, ventas, gastos, pagos, saldos ni planillas históricas.
 * - No inventar: un precio se toma solo si es único e inequívoco; cualquier ambigüedad
 *   se informa como incidencia y el valor queda pendiente.
 * - Los encabezados se reconocen por alias; si no se reconocen, se informa sin suponer.
 */
import { emptyPayload, stableKey, type ImportPayload } from './payload.ts'

export type Cell = string | number | boolean | Date | null
export interface SheetMatrix {
  name: string
  rows: Cell[][]
}

export interface Issue {
  severity: 'error' | 'warning' | 'info'
  sheet: string
  message: string
}

export interface ExtractOptions {
  sourceName: string
  checksum: string
  /** Fecha de vigencia de precios y salarios cargados (AAAA-MM-DD). */
  validFrom: string
  /** Divisor diario de salario (la fuente usa 30). */
  salaryDayDivisor: number
}

export interface ExtractResult {
  payload: ImportPayload
  issues: Issue[]
}

export const SHEETS = {
  products: 'PRODUCTOS VENTA',
  supplies: 'INVENTARIO PODOLOGIA',
  payroll: 'PLANILLA',
  appointments: 'CITAS JUNIO',
  expenses: 'CONTROL DE GASTOS',
} as const

const ALIASES = {
  productName: ['producto', 'productos', 'descripcion', 'nombre', 'articulo', 'nombre del producto'],
  price: ['precio', 'precio de venta', 'precio venta', 'p venta', 'precio unitario', 'pvp'],
  sku: ['codigo', 'sku', 'cod'],
  supplyName: ['insumo', 'insumos', 'material', 'producto', 'descripcion', 'nombre', 'articulo'],
  unit: ['unidad', 'unidad de medida', 'presentacion', 'um'],
  staffName: ['nombre', 'nombres', 'empleado', 'colaborador', 'trabajador', 'nombre completo'],
  role: ['cargo', 'puesto', 'funcion'],
  salary: ['salario', 'salario mensual', 'sueldo', 'salario base', 'sueldo mensual'],
  service: ['servicio', 'servicios', 'tratamiento', 'procedimiento'],
  amount: ['monto', 'precio', 'valor', 'total', 'cobro', 'importe'],
}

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

const TECHNICIAN_ROLE = /podolog|tecnic|manicur|pedicur|masaj/

export function norm(value: Cell | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value instanceof Date ? value.toISOString() : value)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function text(value: Cell | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value).replace(/\s+/g, ' ').trim()
}

/** Número inequívoco de una celda (admite "C$ 1,250.00"); null si no es un número. */
export function toNumber(value: Cell | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const cleaned = value.replace(/c\$|nio|cordobas?/gi, '').replace(/\s/g, '')
  if (!/^-?\d{1,3}(,\d{3})*(\.\d+)?$|^-?\d+(\.\d+)?$/.test(cleaned)) return null
  return Number(cleaned.replace(/,/g, ''))
}

const round2 = (n: number) => Math.round(n * 100) / 100

interface Table {
  headerRow: number
  columns: Record<string, number>
  rows: Cell[][]
}

/** Localiza la fila de encabezados (primeras 15 filas) y las columnas por alias. */
function locateTable(sheet: SheetMatrix, wanted: Record<string, string[]>, required: string): Table | null {
  const limit = Math.min(sheet.rows.length, 15)
  for (let r = 0; r < limit; r++) {
    const headers = (sheet.rows[r] ?? []).map(norm)
    const columns: Record<string, number> = {}
    for (const [field, aliases] of Object.entries(wanted)) {
      const index = headers.findIndex((h) => aliases.includes(h))
      if (index >= 0 && !Object.values(columns).includes(index)) columns[field] = index
    }
    if (columns[required] !== undefined) return { headerRow: r, columns, rows: sheet.rows.slice(r + 1) }
  }
  return null
}

const isTotalRow = (name: string) => /^(total|subtotal|totales|suma)\b/.test(norm(name))

function findSheet(sheets: SheetMatrix[], name: string): SheetMatrix | undefined {
  return sheets.find((s) => norm(s.name) === norm(name))
}

export function extractCatalog(sheets: SheetMatrix[], options: ExtractOptions): ExtractResult {
  const payload = emptyPayload(options.sourceName, options.checksum)
  const issues: Issue[] = []
  const known = new Set(Object.values(SHEETS).map(norm))

  for (const s of sheets) {
    if (!known.has(norm(s.name)))
      issues.push({ severity: 'info', sheet: s.name, message: 'Hoja no reconocida: se ignora.' })
  }
  for (const name of Object.values(SHEETS)) {
    if (!findSheet(sheets, name))
      issues.push({ severity: 'warning', sheet: name, message: 'Hoja esperada no encontrada.' })
  }

  extractProducts(findSheet(sheets, SHEETS.products), payload, issues, options)
  extractSupplies(findSheet(sheets, SHEETS.supplies), payload, issues)
  extractStaff(findSheet(sheets, SHEETS.payroll), payload, issues, options)
  extractServices(findSheet(sheets, SHEETS.appointments), payload, issues)

  if (findSheet(sheets, SHEETS.expenses)) {
    issues.push({
      severity: 'info',
      sheet: SHEETS.expenses,
      message: 'Gastos históricos: no se cargan (inicio sin transacciones).',
    })
  }
  issues.push({
    severity: 'warning',
    sheet: SHEETS.payroll,
    message:
      'Reglas de comisión: no se extraen automáticamente. Deben validarse (servicios variables, productos y equipo) y aportarse en un archivo de reglas aprobado.',
  })
  return { payload, issues }
}

function extractProducts(sheet: SheetMatrix | undefined, payload: ImportPayload, issues: Issue[], o: ExtractOptions) {
  if (!sheet) return
  const table = locateTable(sheet, { name: ALIASES.productName, price: ALIASES.price, sku: ALIASES.sku }, 'name')
  if (!table) {
    issues.push({ severity: 'error', sheet: sheet.name, message: 'No se encontró la columna de nombre de producto.' })
    return
  }
  if (table.columns.price === undefined) {
    issues.push({
      severity: 'warning',
      sheet: sheet.name,
      message: 'No se encontró columna de precio: los productos quedan sin precio.',
    })
  }
  const grouped = new Map<string, { name: string; prices: Set<number>; sku: string | null; invalid: number }>()
  for (const row of table.rows) {
    const name = text(row[table.columns.name!])
    if (!name || isTotalRow(name)) continue
    const key = stableKey('item', name)
    const entry = grouped.get(key) ?? { name, prices: new Set<number>(), sku: null, invalid: 0 }
    if (table.columns.price !== undefined) {
      const value = toNumber(row[table.columns.price])
      if (value !== null && value >= 0) entry.prices.add(round2(value))
      else if (text(row[table.columns.price])) entry.invalid++
    }
    if (table.columns.sku !== undefined && !entry.sku) {
      const sku = text(row[table.columns.sku]).toUpperCase()
      entry.sku = /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(sku) ? sku : null
    }
    grouped.set(key, entry)
  }
  for (const [key, entry] of grouped) {
    payload.items.push({ source_key: key, sku: entry.sku, name: entry.name, kind: 'producto' })
    const prices = [...entry.prices]
    if (prices.length === 1) {
      payload.item_prices.push({
        source_key: `iprice:${key.slice(5)}`,
        item_key: key,
        valid_from: o.validFrom,
        sale_price: prices[0]!,
      })
    } else if (prices.length > 1) {
      issues.push({
        severity: 'warning',
        sheet: sheet.name,
        message: `«${entry.name}»: precios distintos (${prices.sort((a, b) => a - b).join(', ')}). Queda sin precio hasta confirmar.`,
      })
    } else if (table.columns.price !== undefined) {
      issues.push({
        severity: 'warning',
        sheet: sheet.name,
        message: `«${entry.name}»: sin precio numérico. Queda pendiente.`,
      })
    }
    if (entry.invalid > 0) {
      issues.push({
        severity: 'info',
        sheet: sheet.name,
        message: `«${entry.name}»: ${entry.invalid} celda(s) de precio no numéricas ignoradas.`,
      })
    }
  }
}

function extractSupplies(sheet: SheetMatrix | undefined, payload: ImportPayload, issues: Issue[]) {
  if (!sheet) return
  const table = locateTable(sheet, { name: ALIASES.supplyName, unit: ALIASES.unit }, 'name')
  if (!table) {
    issues.push({
      severity: 'error',
      sheet: sheet.name,
      message: 'No se encontró la columna de nombre del suministro.',
    })
    return
  }
  const productKeys = new Set(payload.items.map((i) => i.source_key))
  const seen = new Set<string>()
  for (const row of table.rows) {
    const name = text(row[table.columns.name!])
    if (!name || isTotalRow(name)) continue
    let key = stableKey('supply', name)
    if (seen.has(key)) continue
    seen.add(key)
    if (productKeys.has(stableKey('item', name))) {
      issues.push({
        severity: 'info',
        sheet: sheet.name,
        message: `«${name}» también es producto comercial: se registra por separado como suministro clínico.`,
      })
    }
    key = key.replace(/^supply:/, 'item:suministro-')
    const rawUnit = table.columns.unit !== undefined ? norm(row[table.columns.unit]) : ''
    const unit = UNIT_ALIASES[rawUnit]
    if (rawUnit && !unit) {
      issues.push({
        severity: 'info',
        sheet: sheet.name,
        message: `«${name}»: unidad «${rawUnit}» no reconocida; se usa «unidad».`,
      })
    }
    payload.items.push({ source_key: key.slice(0, 85), name, kind: 'suministro', unit_code: unit ?? 'unidad' })
  }
  issues.push({
    severity: 'info',
    sheet: sheet.name,
    message: 'Existencias: no se cargan saldos; la existencia inicial se registra por conteo.',
  })
}

function extractStaff(sheet: SheetMatrix | undefined, payload: ImportPayload, issues: Issue[], o: ExtractOptions) {
  if (!sheet) return
  const table = locateTable(sheet, { name: ALIASES.staffName, role: ALIASES.role, salary: ALIASES.salary }, 'name')
  if (!table) {
    issues.push({ severity: 'error', sheet: sheet.name, message: 'No se encontró la columna de nombre del personal.' })
    return
  }
  const salaries = new Map<string, Set<number>>()
  for (const row of table.rows) {
    const name = text(row[table.columns.name!])
    if (!name || isTotalRow(name)) continue
    const key = stableKey('staff', name)
    if (!payload.staff_members.some((s) => s.source_key === key)) {
      const role = table.columns.role !== undefined ? text(row[table.columns.role]) || null : null
      const technician = role ? TECHNICIAN_ROLE.test(norm(role)) : false
      payload.staff_members.push({ source_key: key, full_name: name, role_title: role, is_technician: technician })
      if (!role) {
        issues.push({
          severity: 'warning',
          sheet: sheet.name,
          message: `«${name}»: sin cargo; verificar si atiende pacientes.`,
        })
      }
    }
    if (table.columns.salary !== undefined) {
      const value = toNumber(row[table.columns.salary])
      const set = salaries.get(key) ?? new Set<number>()
      if (value !== null && value > 0) set.add(round2(value))
      salaries.set(key, set)
    }
  }
  for (const member of payload.staff_members) {
    const set = [...(salaries.get(member.source_key) ?? [])]
    const salary = set.length === 1 ? set[0]! : null
    if (set.length !== 1) {
      issues.push({
        severity: 'warning',
        sheet: sheet.name,
        message:
          set.length > 1
            ? `«${member.full_name}»: salarios distintos (${set.join(', ')}). Base salarial pendiente de validar.`
            : `«${member.full_name}»: sin base salarial en la fuente. Pendiente de validar.`,
      })
    }
    payload.staff_compensation.push({
      source_key: `comp:${member.source_key.slice(6)}`,
      staff_key: member.source_key,
      valid_from: o.validFrom,
      monthly_base_salary: salary,
      salary_day_divisor: o.salaryDayDivisor,
    })
  }
  issues.push({
    severity: 'info',
    sheet: sheet.name,
    message:
      'Técnicos inferidos por cargo (podología, manicura/pedicura, masajes): verificar antes de habilitar la agenda.',
  })
}

function extractServices(sheet: SheetMatrix | undefined, payload: ImportPayload, issues: Issue[]) {
  if (!sheet) return
  // Solo se leen las columnas de servicio y monto; los datos de pacientes no se procesan.
  const table = locateTable(sheet, { service: ALIASES.service, amount: ALIASES.amount }, 'service')
  if (!table) {
    issues.push({ severity: 'error', sheet: sheet.name, message: 'No se encontró la columna de servicio.' })
    return
  }
  const observed = new Map<string, { name: string; amounts: number[] }>()
  for (const row of table.rows) {
    const name = text(row[table.columns.service!])
    if (!name || isTotalRow(name)) continue
    const key = stableKey('srv', name)
    const entry = observed.get(key) ?? { name, amounts: [] }
    if (table.columns.amount !== undefined) {
      const value = toNumber(row[table.columns.amount])
      if (value !== null && value > 0) entry.amounts.push(round2(value))
    }
    observed.set(key, entry)
  }
  for (const [key, entry] of observed) {
    payload.services.push({ source_key: key, name: entry.name, category_key: null, duration_minutes: null })
    const distinct = [...new Set(entry.amounts)].sort((a, b) => a - b)
    issues.push({
      severity: 'warning',
      sheet: sheet.name,
      message: distinct.length
        ? `«${entry.name}»: importes observados ${distinct.length === 1 ? distinct[0] : `${distinct[0]}–${distinct.at(-1)}`} en ${entry.amounts.length} registro(s). Tarifa y duración pendientes de confirmar.`
        : `«${entry.name}»: sin importes observados. Tarifa y duración pendientes de confirmar.`,
    })
  }
  issues.push({ severity: 'info', sheet: sheet.name, message: 'Citas y pacientes históricos: no se cargan.' })
}
