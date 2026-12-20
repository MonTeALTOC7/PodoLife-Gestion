/**
 * Libro de prueba con la ESTRUCTURA de la fuente aprobada y datos FICTICIOS.
 *
 * Reproduce lo descrito por el propietario y la auditoría:
 * - PRODUCTOS VENTA: catálogo de 8 productos, sin columna de precio.
 * - INVENTARIO PODOLOGIA: 13 insumos con unidad y existencia (la existencia no se carga).
 * - PLANILLA: «Nombre del Empleado» y «Monto de Salario Mensual», salario diario por fórmula (/30),
 *   comisión de equipo 4 % por fórmula; 4 empleados ficticios, uno sin salario.
 * - CITAS JUNIO: dos secciones repetidas (semanas) con importes de servicios en columnas distintas,
 *   productos con su precio, comisiones por fórmula (servicios variables, productos 20 %).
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
} as const

export const PRODUCTS = [
  'YODO',
  'BENZATOL',
  'UREA',
  'TRIPLE ANTIBIOTICO',
  'CREMA HIDRATANTE',
  'SPRAY PEQUEÑO',
  'TALCO',
  'CREMA DE SEBO',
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
  { name: 'ANA FICTICIA LÓPEZ', salary: 9000 as number | null, attends: 'Ana' },
  { name: 'BERTA FICTICIA RUIZ', salary: 8500 as number | null, attends: 'Berta' },
  { name: 'CARLA FICTICIA MORA', salary: 7000 as number | null, attends: null },
  { name: 'DIANA FICTICIA PAZ', salary: null as number | null, attends: null },
]

type Visit = {
  day: number
  tech: string
  podologia?: number
  manicura?: number
  gel?: number
  masaje?: number
  product?: [string, number]
  serviceRate?: number
  pay: string
}

const WEEK_1: Visit[] = [
  { day: 15, tech: 'Ana', podologia: 580, product: ['YODO', 160], serviceRate: 0.4, pay: 'Efectivo' },
  { day: 15, tech: 'Berta', manicura: 150, gel: 150, serviceRate: 0.5, pay: 'Tarjeta' },
  { day: 16, tech: 'Ana', podologia: 420, product: ['Benzatol', 250], serviceRate: 0.4, pay: 'Transferencia' },
  { day: 17, tech: 'Berta', masaje: 800, serviceRate: 0.3, pay: 'Efectivo' },
  { day: 18, tech: 'Ana', podologia: 700, product: ['CREMA DE SEBO', 920], serviceRate: 0.45, pay: 'Efectivo' },
  { day: 19, tech: 'Berta', manicura: 600, gel: 360, product: ['Urea', 300], serviceRate: 0.5, pay: 'Tarjeta' },
]

const WEEK_2: Visit[] = [
  { day: 22, tech: 'Ana', podologia: 580, product: ['Triple antibiótico', 150], serviceRate: 0.4, pay: 'Efectivo' },
  { day: 23, tech: 'Berta', manicura: 150, product: ['Crema hidratante', 200], serviceRate: 0.4, pay: 'Efectivo' },
  { day: 24, tech: 'Ana', podologia: 580, product: ['spray pequeño', 110], serviceRate: 0.4, pay: 'Tarjeta' },
  { day: 25, tech: 'Ana', podologia: 600, product: ['TALCO', 150], serviceRate: 0.45, pay: 'Efectivo' },
  { day: 26, tech: 'Berta', masaje: 800, product: ['Crema de sebo (fórmula)', 300], serviceRate: 0.3, pay: 'Efectivo' },
  { day: 27, tech: 'Ana', podologia: 580, product: ['YODO', 160], serviceRate: 0.4, pay: 'Efectivo' },
  // «Crema» sola es ambigua (hidratante o de sebo): no debe asignarse a ningún producto.
  { day: 27, tech: 'Berta', manicura: 150, product: ['Crema', 999], serviceRate: 0.5, pay: 'Efectivo' },
]

const APPOINTMENT_HEADER = [
  'FECHA',
  'PACIENTE',
  'TELÉFONO',
  'ATENDIDO POR',
  'PODOLOGÍA',
  'MANICURA/PEDICURA',
  'ESMALTADO GEL',
  'MASAJES',
  'PRODUCTO',
  'PRECIO',
  'COMISIÓN SERVICIO',
  'COMISIÓN PRODUCTO 20%',
  'TOTAL',
  'FORMA DE PAGO',
]

export function buildFictitiousSource(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()

  // ── CITAS JUNIO ──
  const citas = wb.addWorksheet('CITAS JUNIO')
  citas.addRow(['CONTROL DE CITAS — JUNIO 2026 (FICTICIO)'])
  citas.mergeCells('A1:N1')
  let patient = 1
  const addWeek = (title: string, visits: Visit[]) => {
    citas.addRow([])
    citas.addRow([title])
    citas.addRow(APPOINTMENT_HEADER)
    for (const v of visits) {
      const r = citas.rowCount + 1
      const serviceCol = v.podologia ? 'E' : v.manicura ? 'F' : v.masaje ? 'H' : 'G'
      const serviceAmount = v.podologia ?? v.manicura ?? v.masaje ?? v.gel ?? 0
      citas.addRow([
        new Date(Date.UTC(2026, 5, v.day)),
        `Paciente Ficticio ${patient++}`,
        '0000-0000',
        v.tech,
        v.podologia ?? null,
        v.manicura ?? null,
        v.gel ?? null,
        v.masaje ?? null,
        v.product?.[0] ?? null,
        v.product?.[1] ?? null,
        {
          formula: `${serviceCol}${r}*${Math.round((v.serviceRate ?? 0) * 100)}%`,
          result: serviceAmount * (v.serviceRate ?? 0),
        },
        v.product ? { formula: `J${r}*20%`, result: v.product[1] * 0.2 } : null,
        {
          formula: `SUM(E${r}:H${r})+J${r}`,
          result: (v.podologia ?? 0) + (v.manicura ?? 0) + (v.gel ?? 0) + (v.masaje ?? 0) + (v.product?.[1] ?? 0),
        },
        v.pay,
      ])
    }
    const first = citas.rowCount - visits.length + 1
    citas.addRow(['TOTAL', null, null, null, { formula: `SUM(E${first}:E${citas.rowCount})`, result: 0 }])
  }
  addWeek('SEMANA DEL 15 AL 20 DE JUNIO', WEEK_1)
  addWeek('SEMANA DEL 22 AL 27 DE JUNIO', WEEK_2)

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
    'Comisión Equipo 4%',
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
      { formula: `$C$10*4%`, result: 1200 },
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
