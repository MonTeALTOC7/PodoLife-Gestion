/**
 * Reconocimiento de tablas dentro de una hoja: filas de encabezado (incluidas las secciones
 * repetidas, los encabezados en dos filas y el encabezado mixto rótulos + precios unitarios),
 * títulos de sección combinados y el papel de cada columna.
 */
import { displayName, isTotalLabel, norm, text, toNumber, tokens, type Cell } from './text.ts'

export interface SheetMatrix {
  name: string
  rows: Cell[][]
  /** Fórmulas originales por celda (si la hoja las tiene), paralelas a `rows`. */
  formulas?: (string | undefined)[][]
  /** true en las copias de una celda combinada (no en la celda principal). */
  merged?: boolean[][]
}

export type SheetContext = 'products' | 'supplies' | 'payroll' | 'appointments'

export type MetaTag =
  | 'fecha'
  | 'hora'
  | 'persona'
  | 'contacto'
  | 'tecnico'
  | 'pago'
  | 'total'
  | 'cantidad'
  | 'nota'
  | 'numero'
  | 'ajuste'
  | 'existencia'
  | 'costo'
  | 'codigo'
  | 'planilla'
  | 'montoProductos'
  | 'montoServicios'

export type ColumnRole =
  | { kind: 'empty' }
  | { kind: 'unknown' }
  | { kind: 'meta'; tag: MetaTag }
  | { kind: 'commission' }
  | { kind: 'service'; name: string }
  | { kind: 'product'; productKey: string }
  /** Nombre de producto que coincide con varios artículos del catálogo (se resuelve por sección). */
  | { kind: 'productAmbiguous'; candidates: string[] }
  | { kind: 'productName' }
  | { kind: 'serviceName' }
  | { kind: 'price' }
  | { kind: 'staffName' }
  | { kind: 'salary' }
  | { kind: 'dailySalary' }
  | { kind: 'role' }
  | { kind: 'supplyName' }
  | { kind: 'unit' }

export interface Column {
  index: number
  label: string
  role: ColumnRole
}

export interface Section {
  /** Fila (base 0) del primer renglón de encabezado. */
  firstHeaderRow: number
  /** Fila (base 0) del último renglón de encabezado. */
  headerRow: number
  /** Renglón del encabezado con precios unitarios bajo las columnas de producto. */
  priceRow?: number
  /** Título de la sección (p. ej. nombre de la técnica), en una fila combinada sobre el encabezado. */
  title?: { row: number; text: string }
  /** Filas de datos (base 0), hasta la siguiente sección (sin títulos de sección). */
  dataRows: number[]
  columns: Column[]
}

export interface ProductRef {
  key: string
  name: string
  tokens: string[]
}

/** Servicios clínicos reconocibles como encabezado de columna de importes. */
export const SERVICE_HEADER =
  /podolog|quiropod|manicu|pedicu|esmalt|\bgel\b|acrilic|masaj|una encarnada|unas encarnadas|onicocript|onicomic|hongo|callo|heloma|hiperqueratos|papiloma|verruga|reflexolog|\bspa\b|limpieza|consulta|curacion|evaluacion|ortesis|ortonixia|plantilla|corte de una/

/**
 * Nombre normalizado del servicio a partir del rótulo de la fuente. Los rótulos de importe
 * («Monto Servicio Pódologia», «Monto Servicio Manicuire y Pedicuire») designan el servicio, no una tarifa.
 * Las variantes ortográficas documentadas se unifican; el nombre es editable en la aplicación.
 */
const SERVICE_CANONICAL: [RegExp, string][] = [
  [/podolog|quiropod/, 'Podología'],
  [/manicu|pedicu/, 'Manicura y pedicura'],
  [/esmalt|\bgel\b/, 'Esmaltado gel'],
  [/masaj/, 'Masajes'],
]

export function serviceDisplayName(label: Cell | undefined): string {
  const n = norm(label)
  const canonical = SERVICE_CANONICAL.find(([re]) => re.test(n))?.[1]
  if (canonical) return canonical
  const stripped = text(label).replace(
    /^(monto|importe|valor|cobro|precio)?\s*(de(l)?\s+)?(servicios?|tratamientos?)?\s*(de\s+)?/i,
    '',
  )
  return displayName(stripped || text(label))
}

const META: [RegExp, MetaTag][] = [
  [/^(n|no|nro|num|numero|item|correlativo)$/, 'numero'],
  [/fecha|^dia$|^dias$|semana|^mes$/, 'fecha'],
  [/^hora|horario/, 'hora'],
  [/telefono|celular|^cel$|whatsapp|contacto|correo|direccion|cedula|edad/, 'contacto'],
  [
    /^(tecnic[oa]s?|podolog[oa]s?|atendid[oa]( por)?|atiende|responsable|especialista|colaborador[a]?|personal)$/,
    'tecnico',
  ],
  [/paciente|cliente|^nombres?$|nombre del paciente|nombre completo/, 'persona'],
  [
    /pago|efectivo|tarjeta|transferencia|banco|deposito|\bpos\b|abono|saldo|deuda|credito|pendiente|cambio|metodo|forma/,
    'pago',
  ],
  [/total|subtotal|suma|ingreso|neto|bruto|devengad/, 'total'],
  [/^cant|cantidad|unidades|qty/, 'cantidad'],
  [/observ|nota|comentario|estado|confirm|asisti|referid|motivo|firma/, 'nota'],
  [/descuento|propina|extra|adelanto|prestamo|deduccion|inss|ir\b|vacacion|aguinaldo/, 'ajuste'],
  [/existencia|stock|inventario|entrada|salida|disponible|minimo|maximo/, 'existencia'],
  [/costo|compra|proveedor/, 'costo'],
  [/^(codigo|cod|sku|ref|referencia)$/, 'codigo'],
]

const meta = (n: string): MetaTag | null => META.find(([re]) => re.test(n))?.[1] ?? null

/**
 * Productos del catálogo a los que puede referirse un texto:
 * 1) todas las palabras del producto aparecen en el texto (se prefiere el más específico);
 * 2) todas las palabras del texto pertenecen al producto;
 * 3) la palabra principal del texto (≥ 4 letras) pertenece a un único producto del catálogo
 *    (alias documentados: «Spray 100ml» / «Spray FMC 100ml» → «Spray peq»).
 */
export function productCandidates(value: Cell | undefined, catalog: ProductRef[]): ProductRef[] {
  const list = tokens(value)
  const words = new Set(list)
  if (!words.size || catalog.length === 0) return []
  const full = catalog.filter((p) => p.tokens.length > 0 && p.tokens.every((t) => words.has(t)))
  if (full.length) {
    const max = Math.max(...full.map((p) => p.tokens.length))
    return full.filter((p) => p.tokens.length === max)
  }
  const partial = catalog.filter((p) => [...words].every((t) => p.tokens.includes(t)))
  if (partial.length) return partial
  const head = list[0]!
  if (head.length < 4 || /^\d/.test(head)) return []
  return catalog.filter((p) => p.tokens.includes(head))
}

/** Producto del catálogo al que se refiere un texto, solo si la coincidencia es única. */
export function matchProduct(value: Cell | undefined, catalog: ProductRef[]): ProductRef | null {
  const found = productCandidates(value, catalog)
  return found.length === 1 ? found[0]! : null
}

export function classifyHeader(label: Cell | undefined, ctx: SheetContext, catalog: ProductRef[] = []): ColumnRole {
  const n = norm(label)
  if (!n) return { kind: 'empty' }
  if (/comis/.test(n)) return { kind: 'commission' }

  switch (ctx) {
    case 'products': {
      if (/precio|valor de venta|p venta|pvp/.test(n) && !/costo|compra/.test(n)) return { kind: 'price' }
      if (/^(producto|productos|descripcion|nombre|articulo|articulos|detalle)$|nombre del producto|^producto/.test(n))
        return { kind: 'productName' }
      const tag = meta(n)
      return tag ? { kind: 'meta', tag } : { kind: 'unknown' }
    }
    case 'supplies': {
      if (/unidad|presentacion|^um$|medida/.test(n)) return { kind: 'unit' }
      if (
        /^(insumo|insumos|material|materiales|producto|productos|descripcion|nombre|articulo|articulos|detalle)$/.test(
          n,
        )
      )
        return { kind: 'supplyName' }
      if (/^(insumo|material|nombre del)/.test(n)) return { kind: 'supplyName' }
      const tag = meta(n)
      return tag ? { kind: 'meta', tag } : { kind: 'unknown' }
    }
    case 'payroll': {
      if (/(salario|sueldo).*(diario|dia)|diario|por dia/.test(n)) return { kind: 'dailySalary' }
      if (
        /monto de salario|salario mensual|sueldo mensual|salario base|sueldo base|^salario$|^sueldo$/.test(n) &&
        !/devengad|neto|bruto|quincen|pagar|pagado/.test(n)
      )
        return { kind: 'salary' }
      if (/^(cargo|puesto|funcion|area|ocupacion)/.test(n)) return { kind: 'role' }
      if (/nombre|empleado|colaborador|trabajador|^personal$/.test(n) && !/firma/.test(n)) return { kind: 'staffName' }
      const tag = meta(n)
      return tag ? { kind: 'meta', tag: tag === 'persona' ? 'planilla' : tag } : { kind: 'unknown' }
    }
    case 'appointments': {
      if (typeof label === 'number' || label instanceof Date || toNumber(label) !== null) return { kind: 'unknown' }
      if (!/total|precio|cant/.test(n)) {
        const found = productCandidates(label, catalog)
        if (found.length === 1) return { kind: 'product', productKey: found[0]!.key }
        if (found.length > 1) return { kind: 'productAmbiguous', candidates: found.map((p) => p.key) }
      }
      const tag = meta(n)
      if (tag && tag !== 'persona') return { kind: 'meta', tag }
      if (
        /^(producto|productos|articulo|articulos)$|nombre del producto|^producto (vendido|venta)|^venta de producto/.test(
          n,
        )
      )
        return { kind: 'productName' }
      if (/^(servicio|servicios|tratamiento|tratamientos|procedimiento|procedimientos)$|servicio realizado/.test(n))
        return { kind: 'serviceName' }
      // Un rótulo de importe con nombre de servicio («Monto Servicio Pódologia») designa el servicio.
      if (SERVICE_HEADER.test(n)) return { kind: 'service', name: serviceDisplayName(label) }
      if (/precio|monto|valor|importe|cobro|tarifa/.test(n)) return { kind: 'price' }
      if (tag === 'persona') return { kind: 'meta', tag }
      return { kind: 'unknown' }
    }
  }
}

const recognized = (r: ColumnRole) => r.kind !== 'empty' && r.kind !== 'unknown'
const isProductRole = (r: ColumnRole | undefined) => r?.kind === 'product' || r?.kind === 'productAmbiguous'

/** Valor visible de una celda: las copias de una celda combinada cuentan como vacías. */
export function cellAt(sheet: SheetMatrix, r: number, c: number): Cell {
  if (sheet.merged?.[r]?.[c]) return null
  return sheet.rows[r]?.[c] ?? null
}

function visibleRow(sheet: SheetMatrix, r: number): Cell[] {
  const row = sheet.rows[r] ?? []
  return Array.from(row, (_, c) => cellAt(sheet, r, c))
}

const isNumeric = (c: Cell) => typeof c === 'number' || toNumber(c) !== null

/**
 * Título de sección: una sola celda con texto (normalmente combinada a lo ancho, p. ej. A109:R109),
 * o el mismo texto repetido en toda la fila cuando el lector no informa las combinaciones.
 */
export function isTitleRow(sheet: SheetMatrix, r: number): boolean {
  const cells = visibleRow(sheet, r).filter((c) => text(c) !== '')
  if (!cells.length || cells.some((c) => c instanceof Date || isNumeric(c))) return false
  if (cells.length === 1) return !isTotalLabel(cells[0])
  return cells.length >= 3 && new Set(cells.map((c) => norm(c))).size === 1
}

/** Fila de totales: rótulo «Total» o alguna fórmula de agregado (SUM/SUMA). */
export function isAggregateRow(sheet: SheetMatrix, r: number): boolean {
  if ((sheet.rows[r] ?? []).some((c) => isTotalLabel(c))) return true
  return (sheet.formulas?.[r] ?? []).some((f) => !!f && /\b(SUM|SUMA|SUBTOTAL)\s*\(/i.test(f))
}

/**
 * Un encabezado solo tiene rótulos: si la fila trae importes o fechas, es una fila de datos
 * (aunque mencione un producto o un medio de pago). La excepción —el renglón de precios
 * unitarios bajo los nombres de producto— se reconoce en `findSections`.
 */
function isHeaderRow(row: Cell[], roles: ColumnRole[], ctx: SheetContext): boolean {
  if (row.some((c) => c instanceof Date || isNumeric(c))) return false
  const known = roles.filter(recognized)
  const has = (k: ColumnRole['kind']) => roles.some((r) => r.kind === k)
  if (known.length < (ctx === 'appointments' ? 2 : 1)) return false
  switch (ctx) {
    case 'products':
      return has('productName')
    case 'supplies':
      return has('supplyName')
    case 'payroll':
      return has('staffName')
    case 'appointments': {
      const texts = row.filter((c) => text(c) !== '').length
      const unknown = texts - known.length
      const products = roles.filter(isProductRole).length
      if (products >= 2 && unknown <= 1) return true
      const anchors = roles.filter(
        (r) => r.kind === 'meta' && ['fecha', 'persona', 'tecnico', 'total', 'pago', 'hora'].includes(r.tag),
      ).length
      const services = roles.filter((r) => r.kind === 'service').length
      return services >= 2 || (known.length >= 3 && (anchors >= 1 || has('serviceName')))
    }
  }
}

/**
 * Renglón inferior de un encabezado de citas con precios unitarios: números solo bajo las columnas
 * de producto del renglón superior (al menos la mitad de ellas), y rótulos reconocidos en el resto.
 */
function isPriceRow(row: Cell[], roles: ColumnRole[], upper: Column[]): boolean {
  if (row.some((c) => c instanceof Date)) return false
  const productCols = upper.filter((c) => isProductRole(c.role)).map((c) => c.index)
  if (productCols.length < 2) return false
  const numericCols = row.flatMap((c, i) => (isNumeric(c) ? [i] : []))
  if (numericCols.length < Math.max(2, Math.ceil(productCols.length / 2))) return false
  if (!numericCols.every((i) => productCols.includes(i))) return false
  return row.every((c, i) => isNumeric(c) || text(c) === '' || recognized(roles[i] ?? { kind: 'empty' }))
}

/**
 * Localiza todas las secciones de una hoja. Admite secciones repetidas (el mismo encabezado más abajo),
 * encabezados en dos filas consecutivas (p. ej. «SERVICIOS» sobre «PODOLOGÍA | MANICURA») y el
 * encabezado de citas con nombres de producto arriba y precios unitarios abajo.
 */
export function findSections(sheet: SheetMatrix, ctx: SheetContext, catalog: ProductRef[] = []): Section[] {
  const sections: Section[] = []
  let current: Section | null = null
  const titles: number[] = []
  for (let r = 0; r < sheet.rows.length; r++) {
    const row = visibleRow(sheet, r)
    const roles = row.map((cell) => classifyHeader(cell, ctx, catalog))
    const columnsOf = (): Column[] =>
      Array.from(row, (cell, index) => ({
        index,
        label: text(cell),
        role: roles[index] ?? { kind: 'empty' },
      }))
    const continuesHeader = current && current.dataRows.length === 0 && current.headerRow === r - 1
    if (continuesHeader && ctx === 'appointments' && isPriceRow(row, roles, current!.columns)) {
      mergeLower(current!, columnsOf())
      current!.headerRow = r
      current!.priceRow = r
      continue
    }
    if (isHeaderRow(row, roles, ctx)) {
      if (continuesHeader) {
        mergeLower(current!, columnsOf())
        current!.headerRow = r
        continue
      }
      current = { firstHeaderRow: r, headerRow: r, dataRows: [], columns: columnsOf() }
      const title = titles.at(-1)
      if (title !== undefined && r - title <= 3) {
        current.title = { row: title, text: text(visibleRow(sheet, title).find((c) => text(c) !== '')) }
      }
      sections.push(current)
      continue
    }
    // Posible título de la sección siguiente; si no precede a un encabezado, sigue siendo un dato.
    if (isTitleRow(sheet, r)) titles.push(r)
    if (current && row.some((c) => text(c) !== '')) current.dataRows.push(r)
  }
  for (const s of sections) {
    // Un título que precede a la sección siguiente no es una fila de datos de la anterior.
    const next = sections.find((x) => x.firstHeaderRow > s.headerRow)
    if (next?.title) s.dataRows = s.dataRows.filter((r) => r !== next.title!.row)
    if (ctx === 'appointments') {
      resolveAmbiguousProducts(s)
      refineByValues(sheet, s)
    }
  }
  return sections
}

/** Encabezado en dos filas: la fila inferior precisa la superior. */
function mergeLower(section: Section, lowerColumns: Column[]) {
  const width = Math.max(lowerColumns.length, section.columns.length)
  section.columns = Array.from({ length: width }, (_, i) => {
    const lower = lowerColumns[i]
    const upper = section.columns[i]
    if (lower && recognized(lower.role) && !(upper && isProductRole(upper.role))) return lower
    return upper ?? lower ?? emptyColumn(i)
  })
}

/**
 * «Crema» frente a «Crema hidratante» y «Crema sebo»: se asigna solo si los demás candidatos ya
 * tienen su propia columna inequívoca en la misma sección. Si no, la columna queda sin producto.
 */
function resolveAmbiguousProducts(section: Section) {
  const taken = new Set(section.columns.flatMap((c) => (c.role.kind === 'product' ? [c.role.productKey] : [])))
  for (const col of section.columns) {
    if (col.role.kind !== 'productAmbiguous') continue
    const left = col.role.candidates.filter((k) => !taken.has(k))
    col.role = left.length === 1 ? { kind: 'product', productKey: left[0]! } : { kind: 'unknown' }
  }
}

const emptyColumn = (index: number): Column => ({ index, label: '', role: { kind: 'empty' } })

/** Una columna «Productos» o «Servicios» con importes (no nombres) no identifica el artículo. */
function refineByValues(sheet: SheetMatrix, section: Section) {
  for (const col of section.columns) {
    if (col.role.kind !== 'productName' && col.role.kind !== 'serviceName') continue
    let numbers = 0
    let texts = 0
    for (const r of section.dataRows) {
      const v = sheet.rows[r]?.[col.index]
      if (toNumber(v) !== null) numbers++
      else if (text(v)) texts++
    }
    if (numbers > texts) {
      col.role = { kind: 'meta', tag: col.role.kind === 'productName' ? 'montoProductos' : 'montoServicios' }
    }
  }
}

export function describeRole(role: ColumnRole): string {
  switch (role.kind) {
    case 'meta':
      return `ignorada (${role.tag})`
    case 'service':
      return `servicio «${role.name}»`
    case 'product':
      return `producto ${role.productKey}`
    case 'productAmbiguous':
      return `producto ambiguo (${role.candidates.join(', ')})`
    default:
      return role.kind
  }
}
