import { expect, test } from '@playwright/test'
import ExcelJS from 'exceljs'
import { expectAccessible, expectNoHorizontalOverflow, login, openCash, trackConsole } from './helpers'

test('sin fondos no sale efectivo: retiro y gasto bloqueados hasta que entra dinero', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page)
  await openCash(page, '0')

  await page.getByRole('button', { name: 'Retiro' }).click()
  const out = page.getByRole('dialog', { name: 'Retiro de efectivo' })
  await out.getByLabel('Monto').fill('900')
  await out.getByLabel('Destino del dinero').selectOption({ label: 'Otra salida que no es gasto' })
  await out.getByLabel('Motivo').fill('Caso sin fondos')
  await out.getByRole('button', { name: 'Guardar' }).click()
  await expect(out.getByRole('alert')).toContainText('No hay efectivo suficiente')
  await expectAccessible(page)
  await out.getByRole('button', { name: 'Cancelar' }).click()

  await page.goto('/gastos')
  await page.getByRole('button', { name: 'Registrar gasto' }).first().click()
  const expense = page.getByRole('dialog', { name: 'Registrar gasto' })
  await expense.getByLabel('Monto').fill('900')
  await expense.getByLabel('Categoría').fill('Limpieza')
  await expense.getByLabel('Descripción').fill('Gasto sin fondos')
  await expense.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(expense.getByRole('alert')).toContainText('No hay efectivo suficiente')
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('asistencia, planilla semanal con bono, pago parcial y reporte gerencial', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page)
  await openCash(page, '50000')

  await page.goto('/planilla')
  await page.getByRole('radio', { name: 'Asistencia' }).click()
  const first = page.getByLabel('Asistencia de Técnico Demo A')
  await first.selectOption({ label: 'Trabajado' })
  await expect(first).toHaveValue('trabajado')
  await expect(page.getByText(/1 trabajados/).first()).toBeVisible()
  await expectAccessible(page)
  await expectNoHorizontalOverflow(page)

  await page.getByRole('radio', { name: 'Planillas' }).click()
  await page.getByRole('button', { name: 'Calcular planilla' }).click()
  const calc = page.getByRole('dialog', { name: 'Calcular planilla' })
  await calc.getByRole('radio', { name: 'Semana' }).click()
  await expect(calc.getByText(/Trabajado 1/)).toBeVisible()
  await calc.getByRole('textbox', { name: /^Bono/ }).first().fill('100')
  await calc.getByLabel('Concepto del bono').fill('Meta semanal ficticia')
  // INSS e IR manuales: restan del neto y quedan en la colilla.
  const before = await calc
    .getByText(/^Neto C\$/)
    .first()
    .textContent()
  await calc.getByRole('textbox', { name: /^INSS/ }).first().fill('10')
  await calc.getByRole('textbox', { name: /^IR/ }).first().fill('5')
  await expect(calc.getByText(/^Neto C\$/).first()).not.toHaveText(before!)
  await expectAccessible(page)
  await expectNoHorizontalOverflow(page)
  await calc.getByRole('button', { name: /^Aprobar/ }).click()
  await expect(calc).toHaveCount(0)

  await page.getByRole('button', { name: 'Pagar a Técnico Demo A' }).click()
  const pay = page.getByRole('dialog', { name: 'Pagar a Técnico Demo A' })
  await expect(pay.getByText('Saldo adeudado')).toBeVisible()
  await expect(pay.getByText(/Efectivo disponible en caja/)).toBeVisible()
  await pay.getByLabel('Monto a pagar').fill('999999')
  await expect(pay.getByRole('button', { name: 'Registrar pago' })).toBeDisabled()
  await pay.getByLabel('Monto a pagar').fill('100')
  await expectAccessible(page)
  await pay.getByRole('button', { name: 'Registrar pago' }).click()
  await expect(pay).toHaveCount(0)

  await page.goto('/reportes?ver=gerencial')
  await expect(page.getByText('Pagos de planilla')).toBeVisible()
  await expect(page.getByText('Resultado operativo').first()).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Excel' }).click()
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(await (await download).path())
  expect(workbook.worksheets.map((w) => w.name)).toEqual(['Resultado', 'Flujo de dinero', 'Pendientes'])
  // Importes numéricos y el neto total es la suma de sus filas.
  const net: number[] = []
  workbook.getWorksheet('Flujo de dinero')!.eachRow((row) => {
    const value = row.getCell(5).value
    if (typeof value === 'number') net.push(value)
  })
  const total = net.pop()!
  expect(net.length).toBeGreaterThan(0)
  expect(total).toBeCloseTo(
    net.reduce((a, b) => a + b, 0),
    2,
  )
  await expectAccessible(page)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
