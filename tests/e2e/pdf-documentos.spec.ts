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
      if (r.width === 0) continue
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
