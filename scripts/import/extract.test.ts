// @vitest-environment node
import ExcelJS from 'exceljs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractCatalog, toNumber, type SheetMatrix } from './extract.ts'
import { payloadSchema, stableKey } from './payload.ts'
import { readWorkbook } from './workbook.ts'

const OPTIONS = { sourceName: 'ficticio.xlsx', checksum: 'a'.repeat(64), validFrom: '2026-06-15', salaryDayDivisor: 30 }

// Libro sintético con datos ficticios (estructura similar a la fuente, valores inventados para prueba).
const SHEETS: SheetMatrix[] = [
  {
    name: 'PRODUCTOS VENTA',
    rows: [
      ['Control de productos (ficticio)'],
      [],
      ['Fecha', 'Producto', 'Cantidad', 'Precio'],
      ['2026-06-15', 'Crema Ficticia A', 1, 100],
      ['2026-06-16', 'Crema Ficticia A', 2, 'C$ 100.00'],
      ['2026-06-16', 'Loción Ficticia B', 1, 50],
      ['2026-06-17', 'Loción Ficticia B', 1, 80],
      ['2026-06-18', 'Talco Ficticio', 1, 'consultar'],
      ['', 'TOTAL', '', 330],
    ],
  },
  {
    name: 'INVENTARIO PODOLOGIA',
    rows: [
      ['Insumo', 'Unidad', 'Existencia'],
      ['Guantes ficticios M', 'Caja', 3],
      ['Algodón ficticio', 'Rollos', 5],
      ['Gel ficticio', 'galón', 1],
      ['Guantes ficticios M', 'Caja', 9],
    ],
  },
  {
    name: 'PLANILLA',
    rows: [
      ['Nombre', 'Cargo', 'Salario', 'Días'],
      ['Persona Ficticia Uno', 'Podóloga', 9000, 15],
      ['Persona Ficticia Dos', 'Recepción', '', 15],
      ['Persona Ficticia Tres', '', 7000, 15],
    ],
  },
  {
    name: 'CITAS JUNIO',
    rows: [
      ['Fecha', 'Paciente', 'Teléfono', 'Servicio', 'Monto'],
      ['2026-06-15', 'Paciente X', '0000', 'Servicio Ficticio', 400],
      ['2026-06-16', 'Paciente Y', '0000', 'Servicio Ficticio', 500],
      ['2026-06-16', 'Paciente Z', '0000', 'Otro Servicio Ficticio', null],
    ],
  },
  { name: 'CONTROL DE GASTOS', rows: [['Fecha', 'Concepto', 'Monto']] },
]

describe('extractCatalog', () => {
  const { payload, issues } = extractCatalog(SHEETS, OPTIONS)
  const messages = issues.map((i) => i.message).join('\n')

  it('produce un documento válido para la función de carga', () => {
    expect(payloadSchema.safeParse(payload).success).toBe(true)
  })

  it('toma el precio solo cuando es único e informa ambigüedades', () => {
    const prices = Object.fromEntries(payload.item_prices.map((p) => [p.item_key, p.sale_price]))
    expect(prices[stableKey('item', 'Crema Ficticia A')]).toBe(100)
    expect(prices[stableKey('item', 'Loción Ficticia B')]).toBeUndefined()
    expect(prices[stableKey('item', 'Talco Ficticio')]).toBeUndefined()
    expect(messages).toMatch(/Loción Ficticia B.*precios distintos \(50, 80\)/)
    expect(messages).toMatch(/Talco Ficticio.*sin precio numérico/)
    expect(payload.items.some((i) => i.name === 'TOTAL')).toBe(false)
  })

  it('distingue suministros clínicos, sin existencias ni duplicados', () => {
    const supplies = payload.items.filter((i) => i.kind === 'suministro')
    expect(supplies.map((s) => [s.name, s.unit_code])).toEqual([
      ['Guantes ficticios M', 'caja'],
      ['Algodón ficticio', 'rollo'],
      ['Gel ficticio', 'unidad'],
    ])
    expect(messages).toMatch(/unidad «galon» no reconocida/)
    expect(JSON.stringify(payload)).not.toMatch(/existencia|stock/i)
  })

  it('carga personal con salario único y deja pendiente el faltante', () => {
    expect(payload.staff_members.map((s) => [s.full_name, s.is_technician])).toEqual([
      ['Persona Ficticia Uno', true],
      ['Persona Ficticia Dos', false],
      ['Persona Ficticia Tres', false],
    ])
    const comp = Object.fromEntries(payload.staff_compensation.map((c) => [c.staff_key, c]))
    expect(comp[stableKey('staff', 'Persona Ficticia Uno')]).toMatchObject({
      monthly_base_salary: 9000,
      salary_day_divisor: 30,
    })
    expect(comp[stableKey('staff', 'Persona Ficticia Dos')]?.monthly_base_salary).toBeNull()
    expect(messages).toMatch(/Persona Ficticia Tres.*sin cargo/)
  })

  it('crea servicios sin tarifa ni duración e informa importes observados', () => {
    expect(payload.services.map((s) => s.name)).toEqual(['Servicio Ficticio', 'Otro Servicio Ficticio'])
    expect(payload.service_prices).toEqual([])
    expect(messages).toMatch(/Servicio Ficticio.*importes observados 400–500 en 2 registro/)
  })

  it('no procesa pacientes, citas, gastos ni reglas de comisión', () => {
    expect(JSON.stringify(payload)).not.toMatch(/Paciente/)
    expect(payload.commission_rules).toEqual([])
    expect(messages).toMatch(/Reglas de comisión: no se extraen/)
    expect(messages).toMatch(/Gastos históricos: no se cargan/)
  })

  it('reporta error si falta la columna principal', () => {
    const r = extractCatalog([{ name: 'PLANILLA', rows: [['Cargo', 'Salario']] }], OPTIONS)
    expect(r.issues.some((i) => i.severity === 'error' && i.sheet === 'PLANILLA')).toBe(true)
  })

  it('genera claves estables e idénticas entre ejecuciones', () => {
    expect(extractCatalog(SHEETS, OPTIONS).payload).toEqual(payload)
    expect(stableKey('item', '  Crema de Sebo (fórmula) ')).toBe('item:crema-de-sebo-formula')
  })
})

describe('toNumber', () => {
  it('interpreta importes con formato y rechaza texto', () => {
    expect(toNumber('C$ 1,250.50')).toBe(1250.5)
    expect(toNumber(300)).toBe(300)
    expect(toNumber('300 o 920')).toBeNull()
    expect(toNumber('')).toBeNull()
  })
})

describe('readWorkbook', () => {
  it('lee un .xlsx real y conserva resultados de fórmulas', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'podolife-import-'))
    try {
      const wb = new ExcelJS.Workbook()
      const ws = wb.addWorksheet('PRODUCTOS VENTA')
      ws.addRow(['Producto', 'Precio'])
      ws.addRow(['Crema Ficticia', { formula: '50*2', result: 100 }])
      const file = join(dir, 'ficticio.xlsx')
      await wb.xlsx.writeFile(file)
      const sheets = await readWorkbook(file)
      expect(sheets[0]?.rows[1]).toEqual(['Crema Ficticia', 100])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
