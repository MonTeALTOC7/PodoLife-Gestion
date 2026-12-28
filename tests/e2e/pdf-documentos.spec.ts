import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { login, openCash } from './helpers'

/**
 * Auditoría de documentos imprimibles con el PDF real (Chromium, papel Carta): sin desbordes de
 * montos, texto exacto y páginas esperadas. Con EVIDENCE_PDF_DIR guarda los PDF de muestra.
 */
test.beforeEach(({ browserName: _browser }, info) => {
  test.skip(info.project.name !== 'escritorio', 'El PDF no depende del viewport')
})

const dir = process.env.EVIDENCE_PDF_DIR

/** Monta la vista de impresión y devuelve los elementos cuyo contenido se sale de su caja. */
async function overflowing(page: Page) {
  return page.evaluate(() => {
    const area = document.querySelector('.print-area')!
    const article = area.querySelector('article')!
    const limit = article.getBoundingClientRect().right + 1
    const bad: string[] = []
    for (const el of area.querySelectorAll<HTMLElement>('*')) {
      const r = el.getBoundingClientRect()
      // El contenedor de varios comprobantes es más ancho que cada uno: no es un desborde.
      if (r.width === 0 || el.querySelector('article')) continue
      const clipped = el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible'
      const outside = r.right > limit
      const spill = el.matches('.doc-kpi-value') && el.scrollWidth > (el.parentElement?.clientWidth ?? 0) + 1
      if (clipped || outside || spill)
        bad.push(
          `${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 40)} «${(el.textContent ?? '').slice(0, 30)}»`,
        )
    }
    return bad
  })
}

async function audit(page: Page, name: string) {
  await page.emulateMedia({ media: 'print' })
  expect(await overflowing(page), `${name}: elementos desbordados`).toEqual([])
  const pdf = await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true })
  if (dir) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${name}.pdf`), pdf)
  }
  const file = join(process.env.TMPDIR ?? '/tmp', `pdf-audit-${name}.pdf`)
  writeFileSync(file, pdf)
  const info = execFileSync('pdfinfo', [file]).toString()
  const text = execFileSync('pdftotext', ['-layout', file, '-']).toString()
  return { text, pages: Number(/Pages:\s+(\d+)/.exec(info)![1]), size: /Page size:\s+(.*)/.exec(info)![1]! }
}

test('arqueo con montos extremos (grande, pequeño y negativo): el PDF real no desborda', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await login(page)
  await openCash(page, '98765432.10')
  await page.getByRole('button', { name: 'Ingreso', exact: true }).click()
  const mv = page.getByRole('dialog', { name: 'Ingreso de efectivo' })
  await mv.getByLabel('Monto').fill('0.05')
  await mv.getByLabel('Origen del dinero').selectOption({ label: 'Otro ingreso que no es venta' })
  await mv.getByLabel('Motivo').fill('Ajuste mínimo')
  await mv.getByRole('button', { name: 'Guardar' }).click()
  await expect(mv).toBeHidden()

  await page.getByRole('button', { name: 'Arqueo y cierre' }).click()
  const dlg = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  await dlg.getByLabel('Efectivo contado').fill('98700000')
  await dlg.getByRole('button', { name: 'Registrar conteo' }).click()
  await expect(dlg.getByText('Reconteo (conteo 2)')).toBeVisible()
  await dlg.getByLabel('Efectivo contado').fill('98700000')
  await dlg.getByLabel('Justificación de la diferencia').fill('Depósito bancario no registrado en el sistema')
  await dlg.getByRole('button', { name: 'Registrar reconteo' }).click()
  await dlg.getByLabel('Motivo de la autorización').fill('Se verificó la boleta del depósito bancario')
  await dlg.getByLabel(/Confirmo que verifiqué la diferencia/).check()
  await dlg.getByRole('button', { name: 'Autorizar cierre excepcional' }).click()
  await expect(page.getByText('La caja está cerrada')).toBeVisible()

  await page
    .getByRole('button', { name: /^Ver arqueo/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Imprimir arqueo' }).click()
  const { text, pages, size } = await audit(page, 'arqueo-excepcional-montos-extremos')
  expect(size).toContain('612 x 792') // Carta
  expect(pages).toBeLessThanOrEqual(2)
  for (const exact of [
    '98,765,432.10',
    '98,765,432.15',
    '98,700,000.00',
    '65,432.15',
    'CIERRE EXCEPCIONAL',
    'Autorización del cierre excepcional',
    'Procedimiento excepcional',
  ]) {
    expect(text, exact).toContain(exact)
  }
  // Un monto nunca se parte en dos líneas.
  expect(text).not.toMatch(/C\$\s*98,765,432\.\s*\n/)
})

test('arqueo cuadrado con montos mínimos', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await login(page)
  await openCash(page, '0.05')
  await page.getByRole('button', { name: 'Arqueo y cierre' }).click()
  const dlg = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  await dlg.getByLabel('Efectivo contado').fill('0.05')
  await dlg.getByRole('button', { name: 'Registrar conteo' }).click()
  await dlg.getByRole('button', { name: 'Cerrar caja' }).click()
  await page
    .getByRole('button', { name: /^Ver arqueo/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Imprimir arqueo' }).click()
  const { text, pages } = await audit(page, 'arqueo-cuadrado-monto-minimo')
  expect(pages).toBe(1)
  expect(text).toContain('0.05')
  expect(text).toMatch(/cuadrada/i)
})

test('el comprobante de venta cabe en una página', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await login(page)
  await openCash(page, '20000')
  await page.goto('/ventas')
  await page.getByLabel('Atendido por').selectOption({ label: 'Técnico Demo A' })
  const catalog = page.getByRole('list', { name: 'Catálogo de venta' })
  await catalog.getByRole('button', { name: /^Servicio demo con tarifa/ }).click()
  await catalog.getByRole('button', { name: /^Producto demo C\$/ }).click()
  await page.getByRole('button', { name: 'Sumar uno a Producto demo' }).click()
  await page.getByLabel('Efectivo recibido').fill('300')
  await page.getByRole('button', { name: /^Cobrar C\$250\.00/ }).click()
  const receipt = page.getByRole('dialog', { name: 'Venta registrada' })
  await expect(receipt).toBeVisible()
  await receipt.getByRole('button', { name: 'Imprimir o PDF' }).click()
  const sale = await audit(page, 'comprobante-venta')
  expect(sale.pages).toBe(1)
  expect(sale.text).toContain('Comprobante interno')
})

test('colilla y reportes: Carta, importes completos y paginación', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await login(page)
  await openCash(page, '50000')

  await page.goto('/ventas')
  await page.getByLabel('Atendido por').selectOption({ label: 'Técnico Demo A' })
  const catalog = page.getByRole('list', { name: 'Catálogo de venta' })
  await catalog.getByRole('button', { name: /^Servicio demo con tarifa/ }).click()
  await catalog.getByRole('button', { name: /^Producto demo C\$/ }).click()
  await page.getByLabel('Efectivo recibido').fill('300')
  await page.getByRole('button', { name: /^Cobrar C\$/ }).click()
  await expect(page.getByRole('dialog', { name: 'Venta registrada' })).toBeVisible()

  await page.goto('/gastos')
  await page.getByRole('button', { name: 'Registrar gasto' }).first().click()
  const expense = page.getByRole('dialog', { name: 'Registrar gasto' })
  await expense.getByLabel('Monto').fill('1234.55')
  await expense.getByLabel('Categoría').fill('Servicios básicos')
  await expense.getByLabel('Descripción').fill('Recibo ficticio')
  await expense.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(expense).toHaveCount(0)

  await page.goto('/planilla')
  await page.getByRole('button', { name: 'Calcular planilla' }).click()
  const calc = page.getByRole('dialog', { name: 'Calcular planilla' })
  await calc.getByRole('radio', { name: 'Otro' }).click()
  await calc.getByRole('textbox', { name: /^Bono/ }).first().fill('150')
  await calc.getByLabel('Concepto del bono').fill('Meta ficticia')
  await calc.getByRole('button', { name: /^Aprobar/ }).click()
  await expect(calc).toHaveCount(0)
  await page.getByRole('button', { name: 'Pagar a Técnico Demo A' }).click()
  const pay = page.getByRole('dialog', { name: 'Pagar a Técnico Demo A' })
  await pay.getByLabel('Monto a pagar').fill('100')
  await pay.getByRole('button', { name: 'Registrar pago' }).click()
  await expect(pay).toHaveCount(0)
  await page.getByRole('button', { name: 'Imprimir comprobantes' }).click()
  const slips = await audit(page, 'comprobante-salarial')
  expect(slips.size).toContain('612 x 792')
  for (const exact of ['Bono', '150.00', 'Total pagado', 'Saldo pendiente', 'Recibí conforme'])
    expect(slips.text, exact).toContain(exact)

  const reports = [
    ['ventas', 'reporte-ventas', 'Ventas'],
    ['gerencial', 'reporte-gerencial', 'Resultado operativo'],
    ['rentabilidad', 'reporte-rentabilidad', 'Costos y precios'],
    ['caja', 'reporte-caja', 'Cajas y arqueos'],
    ['inventario', 'reporte-inventario', 'Existencias'],
    ['compras', 'reporte-compras', 'Servicios básicos'],
    ['comisiones', 'reporte-comisiones', 'Comisión'],
    ['planilla', 'reporte-planilla', 'Planilla por colaborador'],
  ] as const
  for (const [tab, name, expected] of reports) {
    await page.emulateMedia({ media: 'screen' })
    await page.goto(`/reportes?ver=${tab}`)
    await page.getByRole('button', { name: 'Imprimir o PDF' }).click()
    const report = await audit(page, name)
    expect(report.size, name).toContain('612 x 792')
    if (name === 'reporte-planilla') {
      // Los indicadores: Devengado, Neto, Pagado y Pendiente. Neto menos pagado es lo pendiente.
      const line = report.text.split('\n').find((l) => (l.match(/C\$[\d,.]+/g) ?? []).length === 4)!
      const [gross, net, paid, pending] = line.match(/C\$[\d,.]+/g)!.map((v) => Number(v.replace(/[C$,]/g, '')))
      expect(net).toBeGreaterThan(0)
      expect(net).toBeLessThanOrEqual(gross!)
      expect(net! - paid!).toBeCloseTo(pending!, 2)
    }
    expect(report.pages, name).toBeLessThanOrEqual(3)
    expect(report.text, name).toContain(expected)
  }

  await page.emulateMedia({ media: 'screen' })
  await page.goto('/inventario')
  await page.getByRole('button', { name: 'Kárdex de Producto demo', exact: true }).filter({ visible: true }).click()
  await page
    .getByRole('dialog', { name: 'Kárdex · Producto demo' })
    .getByRole('button', { name: 'Imprimir o PDF' })
    .click()
  const kardex = await audit(page, 'kardex')
  expect(kardex.size).toContain('612 x 792')
  expect(kardex.text).toContain('Saldo final')
  expect(kardex.text, 'datos de la clínica en el encabezado').toContain('Clínica Demo QA')
  expect(kardex.text).toContain('V-000001')
})
