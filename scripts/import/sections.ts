/**
 * Reconocimiento de tablas dentro de una hoja: filas de encabezado (incluidas las secciones
 * repetidas y los encabezados en dos filas) y el papel de cada columna.
 */
import { norm, text, toNumber, tokens, type Cell } from './text.ts'

export interface SheetMatrix {
  name: string
  rows: Cell[][]
  /** Fórmulas originales por celda (si la hoja las tiene), paralelas a `rows`. */
  formulas?: (string | undefined)[][]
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
  /** Fila (base 0) del último renglón de encabezado. */
  headerRow: number
  /** Filas de datos (base 0), hasta la siguiente sección. */
  dataRows: number[]
  columns: Column[]
}

export interface ProductRef {
  key: string
  name: string
  tokens: string[]
}

/** Servicios clínicos reconocibles como encabezado de columna de importes. */
const SERVICE_HEADER =
  /podologia|quiropod|manicur|pedicur|esmalt|\bgel\b|acrilic|masaj|una encarnada|unas encarnadas|onicocript|onicomic|hongo|callo|heloma|hiperqueratos|papiloma|verruga|reflexolog|\bspa\b|limpieza|consulta|curacion|evaluacion|ortesis|ortonixia|plantilla|corte de una/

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

/** Producto del catálogo al que se refiere un texto, solo si la coincidencia es única. */
export function matchProduct(value: Cell | undefined, catalog: ProductRef[]): ProductRef | null {
  const words = new Set(tokens(value))
  if (!words.size || catalog.length === 0) return null
  const full = catalog.filter((p) => p.tokens.length > 0 && p.tokens.every((t) => words.has(t)))
  if (full.length === 1) return full[0]!
  if (full.length > 1) {
    const max = Math.max(...full.map((p) => p.tokens.length))
    const best = full.filter((p) => p.tokens.length === max)
    return best.length === 1 ? best[0]! : null
  }
  const partial = catalog.filter((p) => [...words].every((t) => p.tokens.includes(t)))
  return partial.length === 1 ? partial[0]! : null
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
      const product = matchProduct(label, catalog)
      if (product && !/total|precio|cant/.test(n)) return { kind: 'product', productKey: product.key }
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
      if (/precio|monto|valor|importe|cobro|tarifa/.test(n)) return { kind: 'price' }
      if (tag === 'persona') return { kind: 'meta', tag }
      if (SERVICE_HEADER.test(n)) return { kind: 'service', name: text(label) }
      return { kind: 'unknown' }
    }
  }
}

const recognized = (r: ColumnRole) => r.kind !== 'empty' && r.kind !== 'unknown'

/**
 * Un encabezado solo tiene rótulos: si la fila trae importes o fechas, es una fila de datos
 * (aunque mencione un producto o un medio de pago).
 */
function isHeaderRow(row: Cell[], roles: ColumnRole[], ctx: SheetContext): boolean {
  if (row.some((c) => c instanceof Date || typeof c === 'number' || toNumber(c) !== null)) return false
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
      const anchors = roles.filter(
        (r) => r.kind === 'meta' && ['fecha', 'persona', 'tecnico', 'total', 'pago', 'hora'].includes(r.tag),
      ).length
      const services = roles.filter((r) => r.kind === 'service').length
      return services >= 2 || (known.length >= 3 && (anchors >= 1 || has('serviceName')))
    }
  }
}

/**
 * Localiza todas las secciones de una hoja. Admite secciones repetidas (el mismo encabezado más abajo)
 * y encabezados en dos filas consecutivas (p. ej. «SERVICIOS» sobre «PODOLOGÍA | MANICURA»).
 */
export function findSections(sheet: SheetMatrix, ctx: SheetContext, catalog: ProductRef[] = []): Section[] {
  const sections: Section[] = []
  let current: Section | null = null
  for (let r = 0; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? []
    const roles = row.map((cell) => classifyHeader(cell, ctx, catalog))
    if (isHeaderRow(row, roles, ctx)) {
      const columns: Column[] = Array.from(row, (cell, index) => ({
        index,
        label: text(cell),
        role: roles[index] ?? { kind: 'empty' },
      }))
      if (current && current.dataRows.length === 0 && current.headerRow === r - 1) {
        // Encabezado en dos filas: la fila inferior precisa la superior.
        const width = Math.max(columns.length, current.columns.length)
        current.columns = Array.from({ length: width }, (_, i) => {
          const lower = columns[i]
          const upper = current!.columns[i]
          if (lower && recognized(lower.role)) return lower
          return upper ?? lower ?? emptyColumn(i)
        })
        current.headerRow = r
        continue
      }
      current = { headerRow: r, dataRows: [], columns }
      sections.push(current)
      continue
    }
    if (current && row.some((c) => text(c) !== '')) current.dataRows.push(r)
  }
  if (ctx === 'appointments') for (const s of sections) refineByValues(sheet, s)
  return sections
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
    default:
      return role.kind
  }
}
