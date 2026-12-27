import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, login, trackConsole } from './helpers'

const RECEPCION = 'recepcion@qa.podolife.test'

async function addIncome(page: Page, amount: string) {
  await page.getByRole('button', { name: 'Ingreso', exact: true }).click()
  const d = page.getByRole('dialog', { name: 'Ingreso de efectivo' })
  await d.getByLabel('Monto').fill(amount)
  await d.getByLabel('Origen del dinero').selectOption({ label: 'Otro ingreso que no es venta' })
  await d.getByLabel('Motivo').fill('Cobros del día')
  await d.getByRole('button', { name: 'Guardar' }).click()
  await expect(d).toBeHidden()
}

async function openWith(page: Page, fund: string) {
  await page.goto('/caja')
  await page.getByRole('button', { name: 'Abrir caja' }).click()
  const open = page.getByRole('dialog', { name: /Abrir caja/ })
  await open.getByLabel('Fondo inicial en efectivo').fill(fund)
  await open.getByRole('button', { name: 'Abrir caja' }).click()
  await expect(page.getByText('Abierta', { exact: true })).toBeVisible()
}

test('caja cerrada: el texto explica que el efectivo requiere caja abierta', async ({ page }) => {
  await login(page)
  await page.goto('/caja')
  await expect(page.getByText(/requieren una caja abierta/)).toBeVisible()
  await expect(page.getByText(/se pueden cobrar igual/)).toHaveCount(0)
})

test('caso real: fondo 1,000 + ingresos 2,110 = esperado 3,110; contado 3,000 no cierra directo', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page, 'demo', RECEPCION)
  await openWith(page, '1000')
  await addIncome(page, '2110')
  await expect(page.getByText('C$3,110.00').first()).toBeVisible()
  await expect(page.getByText('Efectivo, tarjeta y transferencia')).toBeVisible()
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: 'Arqueo y cierre' }).click()
  const dlg = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  await dlg.getByLabel('Efectivo contado').fill('3000')
  await expect(dlg.getByText('Faltante C$110.00')).toBeVisible()
  await dlg.getByRole('button', { name: 'Registrar conteo' }).click()
  await expect(dlg.getByText('Reconteo (conteo 2)')).toBeVisible()
  await expect(dlg.getByRole('button', { name: 'Cerrar caja' })).toHaveCount(0)

  await dlg.getByLabel('Efectivo contado').fill('3000')
  await dlg.getByLabel('Justificación de la diferencia').fill('corta')
  await dlg.getByRole('button', { name: 'Registrar reconteo' }).click()
  await expect(dlg.getByRole('alert')).toContainText('mínimo 10')
  await dlg.getByLabel('Justificación de la diferencia').fill('Faltan C$110 de un vuelto entregado')
  await dlg.getByRole('button', { name: 'Registrar reconteo' }).click()

  // Recepción no puede autorizar: solo ve que queda pendiente.
  await expect(dlg.getByText(/Una persona autorizada debe aprobar/)).toBeVisible()
  await expect(dlg.getByRole('button', { name: 'Autorizar cierre excepcional' })).toHaveCount(0)
  await expect(dlg.getByRole('button', { name: 'Cerrar caja' })).toHaveCount(0)
  await expectAccessible(page)
  expect(errors).toEqual([])
})

test('el administrador ve la alerta persistente y autoriza; el arqueo conserva la diferencia real', async ({
  page,
}) => {
  await login(page)
  await openWith(page, '1000')
  await addIncome(page, '2110')
  await page.getByRole('button', { name: 'Arqueo y cierre' }).click()
  const dlg = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  await dlg.getByLabel('Efectivo contado').fill('3000')
  await dlg.getByRole('button', { name: 'Registrar conteo' }).click()
  await expect(dlg.getByText('Reconteo (conteo 2)')).toBeVisible()
  await dlg.getByLabel('Efectivo contado').fill('3000')
  await dlg.getByLabel('Justificación de la diferencia').fill('Faltan C$110 de un vuelto entregado')
  await dlg.getByRole('button', { name: 'Registrar reconteo' }).click()
  await expect(dlg.getByText(/Faltante de C\$110\.00/)).toBeVisible()
  await dlg
    .getByRole('button', { name: 'Cancelar' })
    .or(dlg.getByRole('button', { name: /Cerrar/ }).first())
    .first()
    .click()

  // Alerta persistente: también en el Inicio.
  await page.goto('/')
  await expect(page.getByText('Una caja tiene una diferencia pendiente')).toBeVisible()
  await page.goto('/caja')
  await expect(page.getByText('Una caja tiene una diferencia pendiente')).toBeVisible()
  await page.getByRole('button', { name: 'Revisar' }).click()
  const review = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  // Quien contó es el único administrador: procedimiento excepcional, con confirmación expresa.
  await expect(review.getByText('Procedimiento excepcional: un solo administrador')).toBeVisible()
  await review.getByLabel('Motivo de la autorización').fill('Revisado con la cámara y la recepcionista')
  await review.getByLabel(/Confirmo que verifiqué la diferencia/).check()
  await review.getByRole('button', { name: 'Autorizar cierre excepcional' }).click()
  await expect(page.getByText('La caja está cerrada')).toBeVisible()
  await expect(page.getByText('Una caja tiene una diferencia pendiente')).toHaveCount(0)
  await expect(page.getByText('Cierre excepcional').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('Faltante C$110.00').filter({ visible: true }).first()).toBeVisible()
})

test('caja cuadrada: cierre normal', async ({ page }) => {
  await login(page)
  await openWith(page, '500')
  await page.getByRole('button', { name: 'Arqueo y cierre' }).click()
  const dlg = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  await dlg.getByLabel('Contar por denominaciones (opcional)').check()
  await dlg.getByLabel('Cantidad de C$ 500').fill('1')
  await expect(dlg.getByText('Total contado: C$500.00')).toBeVisible()
  await dlg.getByRole('button', { name: 'Registrar conteo' }).click()
  await expect(dlg.getByText('El efectivo cuadra')).toBeVisible()
  await dlg.getByRole('button', { name: 'Cerrar caja' }).click()
  await expect(page.getByText('La caja está cerrada')).toBeVisible()
  await expect(page.getByText('Cuadra').filter({ visible: true }).first()).toBeVisible()
})
