// @vitest-environment node
import ExcelJS from 'exceljs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { extractCatalog, type ExtractResult, type SheetMatrix } from './extract.ts'
import { EXPECTED, STAFF, writeFictitiousSource } from './fixtures/fuente-ficticia.ts'
import { payloadSchema, stableKey } from './payload.ts'
import { findSections, matchProduct, type ProductRef } from './sections.ts'
import { displayName, personName, tokens, toNumber } from './text.ts'
import { readWorkbook } from './workbook.ts'

/** Fila de fórmulas con una sola fórmula en la columna indicada (base 0). */
const formulaAt = (col: number, formula: string): (string | undefined)[] => {
  const row: (string | undefined)[] = Array.from({ length: col }, () => undefined)
  row.push(formula)
  return row
}

const OPTIONS = { sourceName: 'ficticio.xlsx', checksum: 'a'.repeat(64), validFrom: '2026-06-15', salaryDayDivisor: 30 }

describe('fuente con la estructura real (libro .xlsx ficticio)', () => {
  let dir = ''
  let result: ExtractResult
  let sheets: SheetMatrix[]

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'podolife-fuente-'))
    const file = join(dir, 'fuente.xlsx')
    await writeFictitiousSource(file)
    sheets = await readWorkbook(file)
    result = extractCatalog(sheets, OPTIONS)
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  const flag = (entityKey: string | null, field: string) =>
    result.payload.review_flags.find((f) => f.entity_key === entityKey && f.field === field)

  it('produce un documento válido para admin_import_catalog', () => {
    const parsed = payloadSchema.safeParse(result.payload)
    expect(parsed.error?.issues ?? []).toEqual([])
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([])
  })

  it('identifica los 8 productos comerciales y los 13 insumos', () => {
    const products = result.payload.items.filter((i) => i.kind === 'producto')
    const supplies = result.payload.items.filter((i) => i.kind === 'suministro')
    expect(products).toHaveLength(EXPECTED.products)
    expect(supplies).toHaveLength(EXPECTED.supplies)
    expect(products.map((p) => p.name)).toContain('Crema de sebo')
    expect(supplies.find((s) => s.name === 'Algodon')?.unit_code).toBe('rollo')
    expect(supplies.find((s) => s.name === 'Yodo litro')?.unit_code).toBe('unidad')
    // El producto «Yodo» y el insumo «Yodo litro» se mantienen separados.
    expect(new Set(result.payload.items.map((i) => i.source_key)).size).toBe(result.payload.items.length)
  })

  it('toma los 7 precios inequívocos de CITAS JUNIO y deja la crema de sebo en conflicto', () => {
    const prices = Object.fromEntries(result.payload.item_prices.map((p) => [p.item_key, p.sale_price]))
    expect(result.payload.item_prices).toHaveLength(EXPECTED.productPrices)
    expect(prices).toEqual({
      'item:yodo': 160,
      'item:benzatol': 250,
      'item:urea': 300,
      'item:triple-antibiotico': 150,
      'item:crema-hidratante': 200,
      'item:spray-pequeno': 110,
      'item:talco': 150,
    })
    expect(flag('item:crema-de-sebo', 'sale_price')).toMatchObject({ reason: 'conflicto', observed: [300, 920] })
    // «Crema» a secas es ambigua: el 999 no se asigna a ningún producto.
    expect(JSON.stringify(result.payload.item_prices)).not.toContain('999')
    expect(result.payload.item_prices[0]?.notes).toMatch(/^Fuente: CITAS JUNIO!J\d+/)
  })

  it('carga los 4 empleados con «Nombre del Empleado» y su salario mensual disponible', () => {
    expect(result.payload.staff_members).toHaveLength(EXPECTED.staff)
    const salaries = result.payload.staff_compensation.map((c) => c.monthly_base_salary)
    expect(salaries).toEqual(STAFF.map((s) => s.salary))
    expect(salaries.filter((s) => s !== null)).toHaveLength(EXPECTED.salaries)
    expect(result.payload.staff_compensation.every((c) => c.salary_day_divisor === 30)).toBe(true)
    expect(result.issues.map((i) => i.message).join('\n')).toMatch(/Divisor diario 30 verificado en la fuente/)
    expect(flag('staff:diana-ficticia-paz', 'monthly_base_salary')).toMatchObject({ reason: 'ausente' })
    // Las filas de totales, notas y firmas no son empleados.
    expect(result.payload.staff_members.map((s) => s.full_name).join()).not.toMatch(/ventas|elaborado|total/i)
  })

  it('marca como técnico a quien atiende en CITAS JUNIO y deja la marca para confirmar', () => {
    expect(result.payload.staff_members.map((s) => s.is_technician)).toEqual([true, true, false, false])
    expect(flag('staff:ana-ficticia-lopez', 'is_technician')?.reason).toBe('inferido')
  })

  it('crea el catálogo de servicios de las columnas, sin tarifa ni duración', () => {
    expect(result.payload.services.map((s) => s.name)).toEqual([
      'Podología',
      'Manicura/pedicura',
      'Esmaltado gel',
      'Masajes',
    ])
    expect(result.payload.service_prices).toEqual([])
    expect(result.payload.services.every((s) => s.duration_minutes === null)).toBe(true)
    expect(flag('srv:podologia', 'price')).toMatchObject({ reason: 'observado', observed: [420, 580, 600, 700] })
    expect(flag('srv:podologia', 'duration_minutes')?.reason).toBe('ausente')
  })

  it('carga solo las reglas de comisión verificables y marca las variables', () => {
    const rules = Object.fromEntries(result.payload.commission_rules.map((r) => [r.source_key, r]))
    expect(rules['rule:producto']).toMatchObject({ applies_to: 'producto', rate: EXPECTED.rules.producto })
    expect(rules['rule:equipo']).toMatchObject({ applies_to: 'equipo', rate: EXPECTED.rules.equipo })
    expect(rules['rule:producto']?.notes).toMatch(/Verificada en la fuente: CITAS JUNIO!L4 \(etiqueta\)/)
    expect(rules['rule:servicio-podologia']).toBeUndefined()
    expect(flag('rule:servicio-podologia', 'rate')).toMatchObject({ reason: 'variable', observed: [0.4, 0.45] })
    // Masajes: 30 % en todas las observaciones → regla verificada para ese servicio.
    expect(rules['rule:servicio-masajes']).toMatchObject({ rate: 0.3, service_key: 'srv:masajes' })
  })

  it('no lleva pacientes, citas, cobros, gastos ni existencias al documento', () => {
    const json = JSON.stringify(result.payload)
    expect(json).not.toMatch(/Paciente|0000-0000|Efectivo|Tarjeta|Concepto ficticio|existencia/i)
    expect(result.diagnostics.expenseHeaders).toEqual(['FECHA', 'CONCEPTO', 'CATEGORÍA', 'MONTO', 'FORMA DE PAGO'])
  })

  it('reconoce las secciones repetidas de CITAS JUNIO', () => {
    const citas = result.diagnostics.sheets.find((s) => s.sheet === 'CITAS JUNIO')!
    expect(citas.sections.map((s) => s.headerRow)).toEqual([4, 14])
  })

  it('es determinista: la misma fuente produce el mismo documento', () => {
    expect(extractCatalog(sheets, OPTIONS).payload).toEqual(result.payload)
  })
})

describe('variantes de estructura', () => {
  const catalog = (names: string[]): SheetMatrix => ({
    name: 'PRODUCTOS VENTA',
    rows: [['PRODUCTO'], ...names.map((n) => [n])],
  })

  it('lee precios de columnas con nombre de producto y tasas en una celda de parámetro', () => {
    const r = extractCatalog(
      [
        catalog(['Yodo', 'Talco']),
        {
          name: 'CITAS JUNIO',
          rows: [
            ['Comisión productos', '20%'],
            ['FECHA', 'ATENDIDO POR', 'PODOLOGIA', 'YODO', 'TALCO', 'COMISION'],
            [new Date('2026-06-15'), 'X', 580, 160, null, 32],
            [new Date('2026-06-16'), 'Y', 600, null, 150, 30],
          ],
          formulas: [[], [], formulaAt(5, 'D3*$B$1'), formulaAt(5, 'E4*$B$1')],
        },
      ],
      OPTIONS,
    )
    expect(r.payload.item_prices.map((p) => [p.item_key, p.sale_price])).toEqual([
      ['item:yodo', 160],
      ['item:talco', 150],
    ])
    expect(r.payload.commission_rules).toEqual([
      expect.objectContaining({ applies_to: 'producto', rate: 0.2, source_key: 'rule:producto' }),
    ])
  })

  it('admite encabezados en dos filas y no confunde filas de datos con encabezados', () => {
    const sheet: SheetMatrix = {
      name: 'CITAS JUNIO',
      rows: [
        ['FECHA', 'PACIENTE', 'SERVICIOS', 'SERVICIOS', 'TOTAL'],
        [null, null, 'PODOLOGIA', 'MASAJES', null],
        [new Date('2026-06-15'), 'Paciente Efectivo', 580, null, 580],
        ['TOTAL', null, 580, null, 580],
      ],
    }
    const sections = findSections(sheet, 'appointments')
    expect(sections).toHaveLength(1)
    expect(sections[0]!.headerRow).toBe(1)
    expect(sections[0]!.columns.map((c) => c.role.kind)).toEqual(['meta', 'meta', 'service', 'service', 'meta'])
  })

  it('lee el precio de PRODUCTOS VENTA cuando existe la columna', () => {
    const r = extractCatalog(
      [
        {
          name: 'PRODUCTOS VENTA',
          rows: [
            ['Producto', 'Precio de venta C$'],
            ['Talco', 'C$ 150.00'],
          ],
        },
      ],
      OPTIONS,
    )
    expect(r.payload.item_prices.map((p) => p.sale_price)).toEqual([150])
  })

  it('marca porcentajes contradictorios para un mismo destino y no carga la regla', () => {
    const r = extractCatalog(
      [
        {
          name: 'PLANILLA',
          rows: [
            ['Nombre del Empleado', 'Monto de Salario Mensual', 'Comisión equipo 4%'],
            ['Persona Uno', 9000, null],
            [null, 'Nota: comisión equipo 5%', null],
          ],
        },
      ],
      OPTIONS,
    )
    expect(r.payload.commission_rules).toEqual([])
    expect(r.payload.review_flags.find((f) => f.entity_key === 'rule:equipo')).toMatchObject({
      reason: 'conflicto',
      observed: [0.04, 0.05],
    })
  })

  it('usa el divisor indicado si la fuente no lo muestra y lo deja pendiente', () => {
    const r = extractCatalog(
      [
        {
          name: 'PLANILLA',
          rows: [
            ['Nombre del Empleado', 'Monto de Salario Mensual'],
            ['Persona Uno', 9000],
          ],
        },
      ],
      OPTIONS,
    )
    expect(r.payload.staff_compensation[0]).toMatchObject({ monthly_base_salary: 9000, salary_day_divisor: 30 })
    expect(r.payload.review_flags.find((f) => f.field === 'salary_day_divisor')?.reason).toBe('ausente')
  })

  it('informa error si falta la columna principal de una hoja', () => {
    const r = extractCatalog([{ name: 'PLANILLA', rows: [['Cargo', 'Salario']] }], OPTIONS)
    expect(r.issues.some((i) => i.severity === 'error' && i.sheet === 'PLANILLA')).toBe(true)
  })
})

describe('utilidades', () => {
  const refs: ProductRef[] = ['Crema hidratante', 'Crema de sebo', 'Spray pequeño', 'Yodo'].map((name) => ({
    key: stableKey('item', name),
    name,
    tokens: tokens(name),
  }))

  it('asocia un texto a un producto solo si la coincidencia es única', () => {
    expect(matchProduct('CREMA DE SEBO (fórmula)', refs)?.name).toBe('Crema de sebo')
    expect(matchProduct('spray', refs)?.name).toBe('Spray pequeño')
    expect(matchProduct('Crema', refs)).toBeNull()
    expect(matchProduct('Yodo litro', refs)?.name).toBe('Yodo')
    expect(matchProduct('Esmaltado gel', refs)).toBeNull()
  })

  it('interpreta importes con formato y rechaza texto', () => {
    expect(toNumber('C$ 1,250.50')).toBe(1250.5)
    expect(toNumber(300)).toBe(300)
    expect(toNumber('300 o 920')).toBeNull()
    expect(toNumber('')).toBeNull()
  })

  it('presenta nombres en mayúsculas sin alterar su contenido', () => {
    expect(displayName('CREMA DE SEBO')).toBe('Crema de sebo')
    expect(displayName('Talco Mentolado')).toBe('Talco Mentolado')
    expect(personName('ANA FICTICIA LÓPEZ')).toBe('Ana Ficticia López')
    expect(personName('maría de la paz')).toBe('María de la Paz')
    expect(personName('JOSÉ PÉREZ-ÁLVAREZ')).toBe('José Pérez-Álvarez')
    expect(personName('Carla McDonald')).toBe('Carla McDonald')
    expect(stableKey('item', '  Crema de Sebo (fórmula) ')).toBe('item:crema-de-sebo-formula')
  })

  it('conserva fórmulas compartidas y porcentajes al leer un .xlsx', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'podolife-import-'))
    try {
      const wb = new ExcelJS.Workbook()
      const ws = wb.addWorksheet('CITAS JUNIO')
      ws.addRow([100, { formula: 'A1*20%', result: 20, shareType: 'shared', ref: 'B1:B2' }, 0.2])
      ws.addRow([200, { sharedFormula: 'B1', result: 40 }])
      ws.getCell('C1').numFmt = '0%'
      const file = join(dir, 'ficticio.xlsx')
      await wb.xlsx.writeFile(file)
      const [sheet] = await readWorkbook(file)
      expect(sheet?.rows[0]).toEqual([100, 20, '20%'])
      expect(sheet?.formulas?.[1]?.[1]).toBe('A2*20%')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
