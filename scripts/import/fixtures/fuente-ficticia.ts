/**
 * Libro de prueba con la ESTRUCTURA de la fuente aprobada y datos FICTICIOS.
 *
 * Reproduce lo descrito por el propietario y la auditoría independiente del libro original:
 * - PRODUCTOS VENTA: catálogo de 8 productos con la ortografía de la fuente, sin columna de precio.
 * - INVENTARIO PODOLOGIA: 13 insumos con unidad y existencia (la existencia no se carga).
 * - PLANILLA: «Nombre del Empleado» y «Monto de Salario Mensual», salario diario por fórmula (/30);
 *   4 empleados ficticios, uno sin salario.
 * - CITAS JUNIO: cuatro bloques con pares de encabezado en las filas 7/8, 66/67, 110/111 y 125/126.
 *   Primera fila: nombres comerciales en H:O (con alias: «Crema sebo», «Acrema sebo», «Spray FMC 100ml»,
 *   «Crema»). Segunda fila: rótulos en A:G y P:R (servicios con la ortografía real) y precios unitarios
 *   en H:O. Títulos de técnica combinados A:R sobre cada bloque (A109:R109, etc.). P suma cantidades
 *   por precio (la crema de sebo usa 300 frente a 920 del encabezado), Q comisiones de servicio
 *   variables (15/40/50 %), R comisión de productos 20 % y P148 aplica 4 % a los agregados de P.
 * - CONTROL DE GASTOS: estructura de referencia.
 *
 * Los nombres de productos, insumos y montos de referencia son los documentados en docs/PLAN_MAESTRO.md
 * (catálogo, no datos personales). Personas y pacientes son inventados.
 *
 *   node scripts/import/fixtures/fuente-ficticia.ts salida.xlsx
 */
import ExcelJS from 'exceljs'
import { pathToFileURL } from 'node:url'

export const EXPECTED = {
  products: 8,
  supplies: 13,
  productPrices: 7,
  staff: 4,
  salaries: 3,
  services: 4,
  rules: { producto: 0.2, equipo: 0.04 },
  /** Filas reales (base 1) de los pares de encabezado y de los títulos combinados de CITAS JUNIO. */
  headerPairs: [
    [7, 8],
    [66, 67],
    [110, 111],
    [125, 126],
  ],
  titleRows: [6, 65, 109, 124],
  teamRateCell: 'P148',
} as const

/** Catálogo de PRODUCTOS VENTA con la ortografía de la fuente («CREMA CEBO», «SPRAY PEQ»). */
export const PRODUCTS = [
  'YODO',
  'BENZATOL',
  'UREA',
  'TRIPLE ANTIBIOTICO',
  'CREMA HIDRATANTE',
  'SPRAY PEQ',
  'TALCO',
  'CREMA CEBO',
]

/** Precios escritos en el encabezado (segunda fila, H:O) y multiplicadores de las fórmulas P y R. */
const HEADER_PRICES = [160, 250, 300, 150, 200, 110, 150, 920]
const FORMULA_PRICES = [160, 250, 300, 150, 200, 110, 150, 300]

/** Nombres de producto de la primera fila de cada bloque (H:O), con los alias reales del libro. */
const PRODUCT_HEADERS = [
  ['Yodo', 'Benzatol', 'Urea', 'Triple antibiótico', 'Crema hidratante', 'Spray 100ml', 'Talco', 'Crema sebo'],
  ['Yodo', 'Benzatol', 'Urea', 'Triple Antibiotico', 'Crema', 'Spray FMC 100ml', 'Talco', 'Acrema sebo'],
  ['Yodo', 'Benzatol', 'Urea', 'Triple antibiótico', 'Crema hidratante', 'Spray 100ml', 'Talco', 'Crema sebo'],
  ['Yodo', 'Benzatol', 'Urea', 'Triple Antibiotico', 'Crema', 'Spray FMC 100ml', 'Talco', 'Acrema sebo'],
]

const SUPPLIES: [string, string, number][] = [
  ['ACETONA', 'Frasco', 2],
  ['GUANTES TALLA M', 'Caja', 3],
  ['GUANTES TALLA S', 'Caja', 1],
  ['MASCARILLAS', 'Caja', 2],
  ['CREMA LUBRICANTE', 'Frasco', 1],
  ['LIDOCAINA', 'Frasco', 1],
  ['LIMAS CILINDRICAS', 'Unidad', 10],
  ['PODADISCOS', 'Unidades', 20],
  ['TRIPLE ANTIBIOTICO PARA USO', 'Unidad', 2],
  ['REMOVEDOR GEL', 'Frasco', 1],
  ['ALGODON', 'Rollo', 4],
  ['PAPEL TOALLA', 'Rollos', 6],
  ['YODO LITRO', 'Galón', 1],
]

export const STAFF = [
  { name: 'ANA FICTICIA LÓPEZ', salary: 9000 as number | null },
  { name: 'BERTA FICTICIA RUIZ', salary: 8500 as number | null },
  { name: 'CARLA FICTICIA MORA', salary: 7000 as number | null },
  { name: 'DIANA FICTICIA PAZ', salary: null as number | null },
]

/** Una atención ficticia: importes por servicio (D/E/F), cantidades de producto (H:O) y tasa de comisión. */
type Visit = {
  day: number
  d?: number
  e?: number
  f?: number
  qty?: Partial<Record<number, number>>
  rate: number
  pay: string
}

const BLOCKS: { title: string; services: [string, string | null, string | null]; visits: Visit[] }[] = [
  {
    title: 'TÉCNICA: ANA FICTICIA',
    services: ['Monto Servicio Pódologia', 'Monto Servicio Manicuire y Pedicuire', 'Esmaltado Gel'],
    visits: [
      { day: 15, d: 580, qty: { 0: 1 }, rate: 0.4, pay: 'Efectivo' },
      { day: 16, d: 420, qty: { 1: 1 }, rate: 0.4, pay: 'Transferencia' },
      { day: 18, d: 700, qty: { 7: 1 }, rate: 0.5, pay: 'Efectivo' },
      { day: 19, e: 150, f: 150, qty: { 2: 1 }, rate: 0.5, pay: 'Tarjeta' },
    ],
  },
  {
    title: 'TÉCNICA: BERTA FICTICIA',
    services: ['Monto Servicio Pódologia', 'Monto Servicio Manicuire y Pedicuire', 'Esmaltado Gel'],
    visits: [
      { day: 22, e: 600, f: 360, qty: { 4: 1 }, rate: 0.5, pay: 'Efectivo' },
      { day: 23, d: 580, qty: { 3: 1, 5: 1 }, rate: 0.4, pay: 'Efectivo' },
      { day: 24, e: 150, qty: { 6: 2 }, rate: 0.5, pay: 'Tarjeta' },
    ],
  },
  {
    title: 'TÉCNICA: ANA FICTICIA — SEGUNDA SEMANA',
    services: ['Monto Servicio Pódologia', 'Monto Servicio Manicuire y Pedicuire', 'Esmaltado Gel'],
    visits: [
      { day: 25, d: 600, qty: { 0: 1 }, rate: 0.4, pay: 'Efectivo' },
      { day: 26, d: 580, qty: { 7: 1 }, rate: 0.4, pay: 'Efectivo' },
    ],
  },
  {
    title: 'BERTA FICTICIA — MASAJES',
    services: ['Monto Servicio Masajes', null, null],
    visits: [
      { day: 27, d: 800, rate: 0.15, pay: 'Efectivo' },
      { day: 29, d: 800, qty: { 4: 1 }, rate: 0.15, pay: 'Tarjeta' },
    ],
  },
]

const PRODUCT_COLS = 'HIJKLMNO'

function productTotal(r: number) {
  return PRODUCT_COLS.split('')
    .map((c, i) => `${c}${r}*${FORMULA_PRICES[i]}`)
    .join('+')
}

export function buildFictitiousSource(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()

  // ── CITAS JUNIO ── (estructura real: 4 bloques, encabezado en dos filas, títulos combinados)
  const citas = wb.addWorksheet('CITAS JUNIO')
  citas.getCell('A1').value = 'CONTROL DE CITAS — JUNIO 2026 (FICTICIO)'
  citas.mergeCells('A1:R1')
  citas.getCell('A3').value = 'Período: 15 al 29 de junio de 2026'
  let patient = 1
  const totals: string[] = []
  BLOCKS.forEach((block, b) => {
    const [upper, lower] = EXPECTED.headerPairs[b]!
    const titleRow = EXPECTED.titleRows[b]!
    citas.getCell(`A${titleRow}`).value = block.title
    citas.mergeCells(`A${titleRow}:R${titleRow}`)
    PRODUCT_HEADERS[b]!.forEach((name, i) => (citas.getCell(`${PRODUCT_COLS[i]}${upper}`).value = name))
    const labels: Record<string, string | null> = {
      A: 'Fecha',
      B: 'Nombre del paciente',
      C: 'Teléfono',
      D: block.services[0],
      E: block.services[1],
      F: block.services[2],
      G: 'Forma de pago',
      P: 'Total productos',
      Q: 'Comisión servicio',
      R: 'Comisión producto',
    }
    for (const [col, label] of Object.entries(labels)) if (label) citas.getCell(`${col}${lower}`).value = label
    HEADER_PRICES.forEach((price, i) => (citas.getCell(`${PRODUCT_COLS[i]}${lower}`).value = price))

    const next = EXPECTED.titleRows[b + 1] ?? 148
    const totalRow = next - 1
    block.visits.forEach((v, i) => {
      const r = lower + 1 + i
      const cell = (col: string) => citas.getCell(`${col}${r}`)
      cell('A').value = new Date(Date.UTC(2026, 5, v.day))
      cell('B').value = `Paciente Ficticio ${patient++}`
      cell('C').value = '0000-0000'
      if (v.d) cell('D').value = v.d
      if (v.e) cell('E').value = v.e
      if (v.f) cell('F').value = v.f
      cell('G').value = v.pay
      let products = 0
      for (const [index, qty] of Object.entries(v.qty ?? {})) {
        cell(PRODUCT_COLS[Number(index)]!).value = qty
        products += (qty ?? 0) * FORMULA_PRICES[Number(index)]!
      }
      cell('P').value = { formula: productTotal(r), result: products }
      const terms = (['D', 'E', 'F'] as const).filter((c) => v[c.toLowerCase() as 'd' | 'e' | 'f'])
      const service = terms.reduce((sum, c) => sum + (v[c.toLowerCase() as 'd' | 'e' | 'f'] ?? 0), 0)
      cell('Q').value = {
        formula: terms.map((c) => `${c}${r}*${Math.round(v.rate * 100)}%`).join('+'),
        result: service * v.rate,
      }
      // Dos escrituras reales de la comisión de productos: sobre P o con los multiplicadores explícitos.
      cell('R').value =
        b % 2 === 0
          ? { formula: `(${productTotal(r)})*20%`, result: products * 0.2 }
          : { formula: `P${r}*20%`, result: products * 0.2 }
    })
    citas.getCell(`A${totalRow}`).value = 'TOTAL'
    for (const col of ['D', 'E', 'F', 'P', 'Q', 'R']) {
      citas.getCell(`${col}${totalRow}`).value = { formula: `SUM(${col}${lower + 1}:${col}${totalRow - 1})`, result: 0 }
    }
    totals.push(`P${totalRow}`)
  })
  // Regla adicional de equipo: 4 % explícito sobre los agregados de la columna P.
  citas.getCell(EXPECTED.teamRateCell).value = { formula: `SUM(${totals.join(',')})*4%`, result: 0 }

  // ── CONTROL DE GASTOS ──
  const gastos = wb.addWorksheet('CONTROL DE GASTOS')
  gastos.addRow(['CONTROL DE GASTOS (FICTICIO)'])
  gastos.addRow(['FECHA', 'CONCEPTO', 'CATEGORÍA', 'MONTO', 'FORMA DE PAGO'])
  gastos.addRow([new Date(Date.UTC(2026, 5, 16)), 'Concepto ficticio', 'Servicios básicos', 500, 'Efectivo'])

  // ── PRODUCTOS VENTA ──
  const productos = wb.addWorksheet('PRODUCTOS VENTA')
  productos.addRow(['PRODUCTOS DE VENTA'])
  productos.addRow([])
  productos.addRow(['N°', 'PRODUCTO', 'CANTIDAD', 'OBSERVACIÓN'])
  PRODUCTS.forEach((name, i) => productos.addRow([i + 1, name, 3 + i, null]))
  productos.addRow([null, 'TOTAL', 52, null])

  // ── PLANILLA ──
  const planilla = wb.addWorksheet('PLANILLA')
  planilla.addRow(['PLANILLA DE PAGO (FICTICIA)'])
  planilla.addRow(['Período: 15 al 29 de junio de 2026'])
  planilla.addRow([])
  planilla.addRow([
    'N°',
    'Nombre del Empleado',
    'Monto de Salario Mensual',
    'Salario Diario',
    'Días Trabajados',
    'Salario Devengado',
    'Comisión',
    'Total Bruto',
    'Adelantos',
    'Neto a Pagar',
    'Firma',
  ])
  STAFF.forEach((s, i) => {
    const r = planilla.rowCount + 1
    planilla.addRow([
      i + 1,
      s.name,
      s.salary,
      s.salary ? { formula: `C${r}/30`, result: s.salary / 30 } : null,
      15,
      s.salary ? { formula: `D${r}*E${r}`, result: (s.salary / 30) * 15 } : null,
      1000,
      null,
      0,
      null,
      null,
    ])
  })
  planilla.addRow([])
  planilla.addRow([null, 'Ventas del equipo (ficticio)', 30000])
  planilla.addRow([])
  planilla.addRow([null, 'Elaborado por: ____________'])

  // ── INVENTARIO PODOLOGIA ──
  const inventario = wb.addWorksheet('INVENTARIO PODOLOGIA')
  inventario.addRow(['INVENTARIO DE PODOLOGÍA'])
  inventario.addRow(['N°', 'INSUMO', 'UNIDAD', 'CANTIDAD'])
  SUPPLIES.forEach(([name, unit, qty], i) => inventario.addRow([i + 1, name, unit, qty]))
  return wb
}

export async function writeFictitiousSource(path: string) {
  await buildFictitiousSource().xlsx.writeFile(path)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = process.argv[2]
  if (!out) throw new Error('Indique la ruta de salida .xlsx')
  await writeFictitiousSource(out)
  console.log(`Libro ficticio escrito en ${out}`)
}
