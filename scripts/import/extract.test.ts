// @vitest-environment node
import ExcelJS from 'exceljs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { extractCatalog, productMultipliers, type ExtractResult, type SheetMatrix } from './extract.ts'
import { EXPECTED, PRODUCTS, STAFF, writeFictitiousSource } from './fixtures/fuente-ficticia.ts'
import { payloadSchema, stableKey } from './payload.ts'
import { findSections, matchProduct, serviceDisplayName, type ProductRef } from './sections.ts'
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
    expect(products.map((p) => p.source_key)).toEqual(PRODUCTS.map((n) => stableKey('item', n)))
    expect(supplies.find((s) => s.name === 'Algodon')?.unit_code).toBe('rollo')
    expect(supplies.find((s) => s.name === 'Yodo litro')?.unit_code).toBe('unidad')
    // El producto «Yodo» y el insumo «Yodo litro» se mantienen separados.
    expect(new Set(result.payload.items.map((i) => i.source_key)).size).toBe(result.payload.items.length)
  })

  it('reconoce los cuatro bloques de CITAS JUNIO en sus filas reales', () => {
    const citas = result.diagnostics.sheets.find((s) => s.sheet === 'CITAS JUNIO')!
    expect(citas.sections.map((s) => [s.firstHeaderRow, s.headerRow])).toEqual(EXPECTED.headerPairs)
    // La segunda fila del par combina rótulos (A:G, P:R) con precios numéricos (H:O).
    expect(citas.sections.map((s) => s.priceRow)).toEqual(EXPECTED.headerPairs.map(([, lower]) => lower))
    // Los títulos combinados de técnica (A109:R109…) quedan como título del bloque, no como encabezado ni servicio.
    expect(citas.sections.map((s) => s.title)).toEqual(EXPECTED.titleRows.map((r) => `fila ${r}`))
    // El lector marca las copias de la combinación A109:R109 (solo A109 conserva el texto).
    const merged = sheets.find((s) => s.name === 'CITAS JUNIO')!.merged!
    expect(Array.from(merged[108]!.slice(0, 3), Boolean)).toEqual([false, true, true])
    expect(merged[108]!.filter(Boolean)).toHaveLength(17)
    const roles = citas.sections.flatMap((s) => s.columns.map((c) => c.label))
    expect(roles.join('|')).not.toMatch(/TÉCNICA|FICTICIA/)
  })

  it('asocia los alias de H:O a los productos del catálogo', () => {
    const citas = result.diagnostics.sheets.find((s) => s.sheet === 'CITAS JUNIO')!
    const roleOf = (block: number, label: string) => citas.sections[block]!.columns.find((c) => c.label === label)?.role
    expect(roleOf(0, 'Crema sebo')).toBe('producto item:crema-cebo')
    expect(roleOf(1, 'Acrema sebo')).toBe('producto item:crema-cebo')
    expect(roleOf(0, 'Spray 100ml')).toBe('producto item:spray-peq')
    expect(roleOf(1, 'Spray FMC 100ml')).toBe('producto item:spray-peq')
    // «Crema» se resuelve a la hidratante porque la otra crema del bloque ya es la de sebo.
    expect(roleOf(1, 'Crema')).toBe('producto item:crema-hidratante')
    expect(roleOf(3, 'Crema')).toBe('producto item:crema-hidratante')
  })

  it('toma los 7 precios inequívocos del encabezado y deja la crema de sebo en conflicto (920 / 300)', () => {
    const prices = Object.fromEntries(result.payload.item_prices.map((p) => [p.item_key, p.sale_price]))
    expect(result.payload.item_prices).toHaveLength(EXPECTED.productPrices)
    expect(prices).toEqual({
      'item:yodo': 160,
      'item:benzatol': 250,
      'item:urea': 300,
      'item:triple-antibiotico': 150,
      'item:crema-hidratante': 200,
      'item:spray-peq': 110,
      'item:talco': 150,
    })
    expect(flag('item:crema-cebo', 'sale_price')).toMatchObject({ reason: 'conflicto', observed: [300, 920] })
    expect(result.payload.item_prices[0]?.notes).toMatch(/^Fuente: CITAS JUNIO!H8, CITAS JUNIO!P9/)
    // Las cantidades vendidas (1, 2) en H:O no son precios.
    const observed = result.diagnostics.priceObservations.map((o) => o.value)
    expect(observed).not.toContain(1)
    expect(observed).not.toContain(2)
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

  it('marca como técnico a quien figura en los títulos de CITAS JUNIO y deja la marca para confirmar', () => {
    expect(result.payload.staff_members.map((s) => s.is_technician)).toEqual([true, true, false, false])
    expect(flag('staff:ana-ficticia-lopez', 'is_technician')?.reason).toBe('inferido')
  })

  it('normaliza los rótulos D/E/F a 4 servicios únicos, sin tarifa ni duración', () => {
    expect(result.payload.services.map((s) => s.name)).toEqual([
      'Podología',
      'Manicura y pedicura',
      'Esmaltado gel',
      'Masajes',
    ])
    expect(result.payload.services).toHaveLength(EXPECTED.services)
    expect(result.payload.service_prices).toEqual([])
    expect(result.payload.services.every((s) => s.duration_minutes === null)).toBe(true)
    // Los importes de las atenciones son observaciones, no tarifas; las filas TOTAL no cuentan.
    expect(flag('srv:podologia', 'price')).toMatchObject({ reason: 'observado', observed: [420, 580, 600, 700] })
    expect(flag('srv:masajes', 'price')).toMatchObject({ reason: 'observado', observed: [800] })
    expect(flag('srv:podologia', 'duration_minutes')?.reason).toBe('ausente')
  })

  it('carga el 20 % de productos, propone el 4 % de equipo inactivo y no activa reglas de servicios', () => {
    const rules = Object.fromEntries(result.payload.commission_rules.map((r) => [r.source_key, r]))
    expect(Object.keys(rules)).toEqual(['rule:producto', 'rule:equipo'])
    expect(rules['rule:producto']).toMatchObject({ applies_to: 'producto', rate: EXPECTED.rules.producto })
    expect(rules['rule:producto']?.is_active).toBeUndefined()
    expect(rules['rule:producto']?.notes).toMatch(/^Verificada en la fuente: CITAS JUNIO!R9 \(fórmula\)/)
    expect(rules['rule:equipo']).toMatchObject({ applies_to: 'equipo', rate: EXPECTED.rules.equipo, is_active: false })
    expect(rules['rule:equipo']?.notes).toMatch(/CITAS JUNIO!P148 \(agregado\).*Inactiva hasta confirmar la base/)
    expect(flag('rule:equipo', 'activation')).toMatchObject({ reason: 'observado', observed: [0.04] })
    // Q: tasas variables por servicio → solo pendientes, nunca una regla uniforme.
    expect(flag('rule:servicio-podologia', 'rate')).toMatchObject({ reason: 'variable', observed: [0.4, 0.5] })
    expect(flag('rule:servicio-masajes', 'rate')).toMatchObject({ reason: 'observado', observed: [0.15] })
    expect(result.payload.commission_rules.some((r) => r.applies_to === 'servicio')).toBe(false)
  })

  it('registra cada celda de evidencia una sola vez', () => {
    const where = result.diagnostics.commissionEvidence.map((e) => e.where)
    expect(new Set(where).size).toBe(where.length)
    const team = result.diagnostics.commissionEvidence.filter((e) => e.target === 'equipo')
    expect(team).toEqual([expect.objectContaining({ where: `CITAS JUNIO!${EXPECTED.teamRateCell}`, rate: 0.04 })])
    // Las filas TOTAL (SUM) no aportan tasas.
    expect(where.join()).not.toMatch(/!(Q|R)(64|108|123|147)\b/)
  })

  it('no lleva pacientes, citas, cobros, gastos ni existencias al documento', () => {
    const json = JSON.stringify(result.payload)
    expect(json).not.toMatch(/Paciente|0000-0000|Efectivo|Tarjeta|Transferencia|Concepto ficticio|existencia/i)
    expect(result.diagnostics.expenseHeaders).toEqual(['FECHA', 'CONCEPTO', 'CATEGORÍA', 'MONTO', 'FORMA DE PAGO'])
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
    expect(r.issues.map((i) => i.message).join('\n')).toMatch(/confirmar que no son cantidades/)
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

  /** CITAS JUNIO mínima: par de encabezado (nombres / rótulos y precios) y una fila de datos. */
  const citas = (
    upper: (string | null)[],
    lower: (string | number | null)[],
    data: (string | number | Date | null)[][],
  ) => ({
    name: 'CITAS JUNIO',
    rows: [upper, lower, ...data],
  })

  it('acepta un encabezado mixto (rótulos y precios) y no toma las cantidades como precios', () => {
    const r = extractCatalog(
      [
        catalog(['Yodo', 'Talco']),
        citas(
          [null, null, null, 'Yodo', 'Talco', null],
          ['Fecha', 'Paciente', 'Monto Servicio Pódologia', 160, 150, 'Total productos'],
          [[new Date('2026-06-15'), 'X', 580, 2, 1, 470]],
        ),
      ],
      OPTIONS,
    )
    const section = r.diagnostics.sheets.find((s) => s.sheet === 'CITAS JUNIO')!.sections[0]!
    expect([section.firstHeaderRow, section.headerRow, section.priceRow]).toEqual([1, 2, 2])
    expect(r.payload.item_prices.map((p) => [p.item_key, p.sale_price])).toEqual([
      ['item:yodo', 160],
      ['item:talco', 150],
    ])
    expect(r.payload.services.map((s) => s.name)).toEqual(['Podología'])
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([])
  })

  it('deja sin asignar una «Crema» genuinamente ambigua', () => {
    const r = extractCatalog(
      [
        catalog(['Crema hidratante', 'Crema cebo', 'Yodo']),
        citas(
          [null, null, null, 'Crema', 'Yodo'],
          ['Fecha', 'Paciente', 'Monto Servicio Pódologia', 999, 160],
          [[new Date('2026-06-15'), 'X', 580, 1, 1]],
        ),
      ],
      OPTIONS,
    )
    expect(r.payload.item_prices.map((p) => p.item_key)).toEqual(['item:yodo'])
    expect(JSON.stringify(r.payload)).not.toContain('999')
  })

  it('produce una incidencia bloqueante si el libro se reconoce pero se pierden precios o servicios', () => {
    const r = extractCatalog(
      [
        catalog(['Yodo', 'Talco']),
        citas(
          ['Fecha', 'Paciente', 'Yodo', 'Talco', 'Observación'],
          ['TÉCNICA: ANA FICTICIA', null, null, null, null],
          [[new Date('2026-06-15'), 'X', null, null, 'nota']],
        ),
      ],
      OPTIONS,
    )
    const errors = r.issues.filter((i) => i.severity === 'error' && i.sheet === 'CITAS JUNIO')
    const text = errors.map((e) => e.message).join('\n')
    expect(text).toMatch(/ningún precio/)
    expect(text).toMatch(/servicio/)
  })

  it('sin fila de precios, usa los multiplicadores de las fórmulas y no toma las cantidades como precios', () => {
    const r = extractCatalog(
      [
        catalog(['Yodo', 'Talco']),
        {
          name: 'CITAS JUNIO',
          rows: [
            ['Fecha', 'Paciente', 'Monto Servicio Pódologia', 'Yodo', 'Talco', 'Total productos'],
            [new Date('2026-06-15'), 'X', 580, 2, 1, 470],
          ],
          formulas: [[], formulaAt(5, 'D2*160+E2*150')],
        },
      ],
      OPTIONS,
    )
    expect(r.payload.item_prices.map((p) => [p.item_key, p.sale_price])).toEqual([
      ['item:yodo', 160],
      ['item:talco', 150],
    ])
    expect(r.issues.map((i) => i.message).join('\n')).not.toMatch(/confirmar que no son cantidades/)
  })

  it('no toma un título combinado de técnica como encabezado ni como servicio', () => {
    const title = 'TÉCNICA: ANA FICTICIA'
    const sheet: SheetMatrix = {
      name: 'CITAS JUNIO',
      // Expansión de A1:R1: 18 rótulos repetidos (sin marcas de combinación, como en una exportación).
      rows: [
        Array.from({ length: 18 }, () => title),
        ['Fecha', 'Paciente', 'Monto Servicio Pódologia', 'Esmaltado Gel', 'Total servicios'],
        [new Date('2026-06-15'), 'X', 580, null, 580],
      ],
    }
    const sections = findSections(sheet, 'appointments')
    expect(sections).toHaveLength(1)
    expect(sections[0]!.headerRow).toBe(1)
    expect(sections[0]!.title?.text).toBe(title)
    const services = sections[0]!.columns.filter((c) => c.role.kind === 'service')
    expect(services.map((c) => c.role.kind === 'service' && c.role.name)).toEqual(['Podología', 'Esmaltado gel'])
  })

  it('no multiplica la evidencia por las copias de una celda combinada', () => {
    const label = 'Comisión productos 20%'
    const r = extractCatalog(
      [
        {
          name: 'PLANILLA',
          rows: [
            [label, label, label],
            ['Nombre del Empleado', 'Monto de Salario Mensual', null],
            ['Persona Uno', 9000, null],
          ],
          merged: [[false, true, true]],
        },
      ],
      OPTIONS,
    )
    expect(r.diagnostics.commissionEvidence.map((e) => e.where)).toEqual(['PLANILLA!A1'])
    // Una sola celda sin fórmula: queda observada, no activa.
    expect(r.payload.commission_rules.map((x) => x.applies_to)).toEqual(['producto'])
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

  it('reconoce los alias documentados del libro sin resolver ambigüedades', () => {
    const real: ProductRef[] = ['CREMA HIDRATANTE', 'CREMA CEBO', 'SPRAY PEQ', 'TALCO'].map((name) => ({
      key: stableKey('item', name),
      name,
      tokens: tokens(name),
    }))
    expect(matchProduct('Crema sebo', real)?.name).toBe('CREMA CEBO')
    expect(matchProduct('Acrema sebo', real)?.name).toBe('CREMA CEBO')
    expect(matchProduct('Spray 100ml', real)?.name).toBe('SPRAY PEQ')
    expect(matchProduct('Spray FMC 100ml', real)?.name).toBe('SPRAY PEQ')
    expect(matchProduct('Crema', real)).toBeNull()
  })

  it('normaliza los rótulos de servicio con la ortografía real', () => {
    expect(serviceDisplayName('Monto Servicio Pódologia')).toBe('Podología')
    expect(serviceDisplayName('Monto Servicio Manicuire y Pedicuire')).toBe('Manicura y pedicura')
    expect(serviceDisplayName('Esmaltado Gel')).toBe('Esmaltado gel')
    expect(serviceDisplayName('Monto Servicio Masajes')).toBe('Masajes')
  })

  it('extrae los multiplicadores de precio de una fórmula', () => {
    expect(productMultipliers('H9*160+I9*250+O9*300')).toEqual([
      { col: 7, value: 160 },
      { col: 8, value: 250 },
      { col: 14, value: 300 },
    ])
    // Las referencias a otra hoja no son columnas de producto de esta hoja.
    expect(productMultipliers("(160*H9+'OTRA HOJA'!I9*250)*20%")).toEqual([{ col: 7, value: 160 }])
    expect(productMultipliers('P9*20%')).toEqual([])
    expect(productMultipliers('SUM(P9:P20)*4%')).toEqual([])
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
