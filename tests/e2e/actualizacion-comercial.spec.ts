import { expect, test } from '@playwright/test'
import ExcelJS from 'exceljs'
import { expectAccessible, expectNoHorizontalOverflow, login, openCash, trackConsole } from './helpers'

/**
 * Actualización comercial con datos ficticios del escenario QA «demo»: la comisión de producto llega a la
 * planilla separada de la de servicios, la colilla muestra el detalle por venta, el préstamo exige concepto
 * y la rentabilidad registra el costo de referencia sin alterar el costo real.
 */
const shots = process.env.EVIDENCE_DIR

test('venta → planilla con desglose y préstamo → colilla con detalle → rentabilidad y costo', async ({
  page,
}, info) => {
  const errors = trackConsole(page)
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await login(page)
  await openCash(page, '5000')

  // Venta: servicio 100 + 2 × producto 75; regla general de productos 10 % → 15 de comisión.
  await page.goto('/ventas')
  const catalog = page.getByRole('list', { name: 'Catálogo de venta' })
  await page.getByLabel('Atendido por').selectOption({ label: 'Técnico Demo A' })
  await catalog.getByRole('button', { name: /^Servicio demo con tarifa/ }).click()
  await catalog.getByRole('button', { name: /^Producto demo C\$/ }).click()
  await page.getByRole('button', { name: 'Sumar uno a Producto demo' }).click()
  await page.getByLabel('Efectivo recibido').fill('250')
  await page.getByRole('button', { name: /^Cobrar C\$250\.00/ }).click()
  await page.getByRole('dialog', { name: 'Venta registrada' }).getByRole('button', { name: 'Nueva venta' }).click()

  await page.goto('/planilla')
  await page.getByRole('button', { name: 'Calcular planilla' }).first().click()
  const calc = page.getByRole('dialog', { name: 'Calcular planilla' })
  const rowA = calc.locator('div.rounded-xl').filter({ hasText: 'Técnico Demo A' })
  await expect(rowA.getByText(/Servicios C\$0\.00 · Productos C\$15\.00/)).toBeVisible()
  await rowA.getByRole('textbox', { name: /^Cuota de préstamo/ }).fill('20')
  await calc.getByRole('button', { name: /^Aprobar/ }).click()
  await expect(calc.getByText(/^Escriba el concepto del préstamo de/).first()).toBeVisible()
  await rowA.getByLabel('Concepto del préstamo').fill('Préstamo ficticio')
  await expectAccessible(page)
  await expectNoHorizontalOverflow(page)
  if (shots) await page.screenshot({ path: `${shots}/planilla-desglose-${info.project.name}.png`, fullPage: true })
  await calc.getByRole('button', { name: /^Aprobar/ }).click()

  const run = page.getByRole('dialog', { name: /^Planilla PL-/ })
  await expect(run).toBeVisible()
  await run.getByRole('button', { name: 'Imprimir comprobantes' }).click()
  const slip = page.locator('.print-area article').filter({ hasText: 'Técnico Demo A' })
  await expect(slip.getByText('Comisiones por productos')).toHaveCount(1)
  await expect(slip.getByText('Préstamo', { exact: false }).first()).toHaveCount(1)
  await expect(slip.getByText('Detalle de comisiones')).toHaveCount(1)
  await expect(slip.locator('tr').filter({ hasText: 'V-0000' }).first()).toContainText('15.00')
  await page.keyboard.press('Escape')

  await page.goto('/reportes?ver=rentabilidad')
  await expect(page.getByRole('region', { name: 'Productos vendidos' })).toContainText(
    'Producto demo2C$150.00C$80.00C$70.00C$15.00C$55.00',
  )
  // Resumen con cada indicador por separado (todas las ventas tienen costo reconocido).
  const summary = page.getByRole('region', { name: 'Resumen del período' })
  await expect(summary.getByRole('row', { name: /^Costo de inventario C\$/ })).toContainText('C$80.00')
  await expect(summary.getByRole('row', { name: /^Margen comercial C\$/ })).toContainText('C$170.00')
  await expect(summary).not.toContainText('Incompleto')
  await page.getByRole('button', { name: 'Registrar costo' }).click()
  const cost = page.getByRole('dialog', { name: 'Registrar costo de referencia' })
  await cost.getByRole('combobox', { name: /^Producto/ }).selectOption({ label: 'Producto demo' })
  await cost.getByLabel('Costo unitario (C$)').fill('44.18')
  await cost.getByLabel('Precio mayorista (C$)').fill('81.37')
  await cost.getByLabel('Clasificación del producto').selectOption('fabricacion')
  await expectAccessible(page)
  await cost.getByRole('button', { name: 'Guardar' }).click()
  await expect(cost).toHaveCount(0)
  const refCosts = page.getByRole('region', { name: /Costos y precios de referencia/ })
  await expect(refCosts.locator('tr').filter({ hasText: 'Producto demo (fabricación propia)' })).toContainText('44.18')
  // Segundo origen del mismo producto: adquisición, con su propia vigencia.
  await page.getByRole('button', { name: 'Registrar costo' }).click()
  await cost.getByRole('combobox', { name: /^Producto/ }).selectOption({ label: 'Producto demo' })
  await cost.getByLabel('Origen del costo').selectOption('adquisicion')
  await cost.getByLabel('Costo unitario (C$)').fill('70')
  await cost.getByRole('button', { name: 'Guardar' }).click()
  await expect(cost).toHaveCount(0)
  await expect(refCosts.locator('tr').filter({ hasText: 'Producto demo (fabricación propia)' })).toContainText(
    'C$44.18C$70.00',
  )
  await expectNoHorizontalOverflow(page)
  if (shots) await page.screenshot({ path: `${shots}/rentabilidad-${info.project.name}.png`, fullPage: true })

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Excel' }).click()
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(await (await download).path())
  expect(workbook.worksheets.map((w) => w.name)).toEqual(['Resumen', 'Productos', 'Servicios', 'Costos y precios'])
  expect(errors).toEqual([])
})
