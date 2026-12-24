import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, isPhone, login, openCash, trackConsole } from './helpers'

/**
 * Fase 3 con datos ficticios del escenario QA «demo»: punto de venta, comprobante, historial,
 * anulación, inventario (entrada, salida, ajuste, kárdex) y reportes con exportación.
 */

const catalog = (page: Page) => page.getByRole('list', { name: 'Catálogo de venta' })

async function sellServiceAndProducts(page: Page) {
  await page.goto('/ventas')
  await page.getByLabel('Atendido por').selectOption({ label: 'Técnico Demo A' })
  await catalog(page)
    .getByRole('button', { name: /^Servicio demo con tarifa/ })
    .click()
  await catalog(page)
    .getByRole('button', { name: /^Producto demo C\$/ })
    .click()
  await page.getByRole('button', { name: 'Sumar uno a Producto demo' }).click()
}

test.describe('Punto de venta', () => {
  test('cobra servicio y productos en una sola pantalla y emite el comprobante', async ({ page }) => {
    const errors = trackConsole(page)
    await login(page)
    await openCash(page)
    await sellServiceAndProducts(page)
    await expect(page.getByTestId('pos-total')).toHaveText('C$250.00')

    // Descuento con motivo obligatorio
    await page.getByLabel('Descuento', { exact: true }).fill('10')
    await page.getByRole('button', { name: /^Cobrar C\$240\.00/ }).click()
    await expect(page.getByText('Indique el motivo del descuento.')).toBeVisible()
    await page.getByLabel('Motivo del descuento').fill('Cliente frecuente')

    await page.getByLabel('Efectivo recibido').fill('300')
    await expect(page.getByText('Cambio C$60.00')).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await expectAccessible(page)

    await page.getByRole('button', { name: /^Cobrar C\$240\.00/ }).click()
    const receipt = page.getByRole('dialog', { name: 'Venta registrada' })
    await expect(receipt).toBeVisible()
    await expect(receipt.getByText('V-000001')).toBeVisible()
    await expect(receipt.getByText('Comprobante interno · no válido como factura fiscal')).toBeVisible()
    await expect(receipt.getByRole('button', { name: 'Imprimir o PDF' })).toBeEnabled()
    await expectAccessible(page)
    await receipt.getByRole('button', { name: 'Nueva venta' }).click()
    await expect(page.getByTestId('pos-total')).toHaveText('C$0.00')
    // El inventario se descontó: 12 − 2
    await expect(catalog(page).getByRole('button', { name: /^Producto demo C\$/ })).toContainText('Exist. 10')
    expect(errors).toEqual([])
  })

  test('cobra la cita del día con pago combinado y exige la referencia de tarjeta', async ({ page }) => {
    await login(page)
    await openCash(page)
    await page.goto('/ventas')
    await page.getByRole('button', { name: /09:00 Paciente Demo Uno/ }).click()
    await expect(page.getByText('Cobro de la cita de hoy')).toBeVisible()
    await expect(page.getByText('Paciente Demo Uno')).toBeVisible()
    await expect(page.getByTestId('pos-total')).toHaveText('C$100.00')

    await page.getByRole('button', { name: 'Pagar con otro medio también' }).click()
    await page.getByLabel('Monto del pago 1').fill('40')
    await expect(page.getByText('Falta C$60.00')).toBeVisible()
    await page.getByLabel('Monto del pago 2').fill('60')
    await expect(page.getByText('Pagos completos')).toBeVisible()
    await page.getByRole('button', { name: /^Cobrar C\$100\.00/ }).click()
    await expect(page.getByText('Escriba la referencia del pago con tarjeta o transferencia.')).toBeVisible()
    await page.getByLabel('Referencia del pago 2').fill('VOUCHER-77')
    await page.getByRole('button', { name: /^Cobrar C\$100\.00/ }).click()
    const receipt = page.getByRole('dialog', { name: 'Venta registrada' })
    await expect(receipt.getByText('Ref. VOUCHER-77')).toBeVisible()
    await receipt.getByRole('button', { name: 'Nueva venta' }).click()
    // La cita cobrada ya no se ofrece
    await expect(page.getByRole('button', { name: /09:00 Paciente Demo Uno/ })).toHaveCount(0)

    // La venta aparece en el historial del paciente y abre su comprobante.
    await page.goto('/pacientes')
    await page
      .getByRole('link', { name: /Paciente Demo Uno/ })
      .filter({ visible: true })
      .first()
      .click()
    const ventas = page.getByRole('region', { name: 'Historial de ventas' })
    await expect(ventas).toContainText('1 venta(s) pagada(s) por C$100.00')
    await ventas
      .getByRole('button', { name: /Venta / })
      .first()
      .click()
    await expect(page.getByRole('dialog').getByText('Ref. VOUCHER-77')).toBeVisible()
  })

  test('historial: busca la venta, la anula con motivo y repone el inventario', async ({ page }) => {
    await login(page)
    await openCash(page)
    await sellServiceAndProducts(page)
    await page.getByRole('button', { name: /^Cobrar C\$250\.00/ }).click()
    await page.getByRole('dialog', { name: 'Venta registrada' }).getByRole('button', { name: 'Nueva venta' }).click()

    await page.getByRole('radio', { name: 'Ventas realizadas' }).click()
    await expect(page).toHaveURL(/vista=historial/)
    await page.getByRole('searchbox', { name: 'Buscar venta' }).fill('V-000001')
    await page.getByRole('button', { name: 'V-000001' }).filter({ visible: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Venta V-000001' })
    await dialog.getByRole('button', { name: 'Anular' }).click()
    await expect(dialog.getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled()
    await dialog.getByLabel(/^Motivo de la anulación/).fill('Cobro duplicado por error')
    await dialog.getByRole('button', { name: 'Confirmar anulación' }).click()
    await expect(page.getByText('Venta V-000001 anulada')).toBeVisible()
    await expect(dialog.getByText(/ANULADA — Cobro duplicado por error/)).toBeVisible()
    await dialog.getByText('Cerrar', { exact: true }).click()
    await expect(page.getByText('Anulada').filter({ visible: true }).first()).toBeVisible()

    // Los productos regresaron al inventario (12 iniciales)
    await page.getByRole('radio', { name: 'Cobrar' }).click()
    await expect(catalog(page).getByRole('button', { name: /^Producto demo C\$/ })).toContainText('Exist. 12')
  })
})

test.describe('Inventario', () => {
  test('entrada con costo, salida por daño, ajuste por conteo y kárdex', async ({ page }, info) => {
    const errors = trackConsole(page)
    await login(page)
    await openCash(page)
    await page.goto('/inventario')
    await expect(page.getByText('Producto demo sin precio').filter({ visible: true }).first()).toBeVisible()
    await expectAccessible(page)

    await page.getByRole('button', { name: 'Entrada', exact: true }).click()
    let dialog = page.getByRole('dialog', { name: 'Registrar entrada' })
    await dialog.getByLabel('Artículo').selectOption({ label: 'Producto demo (QA-PROD-1)' })
    await dialog.getByLabel('Cantidad').fill('8')
    await dialog.getByLabel(/^Costo unitario/).fill('50')
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Guardar entrada' }).click()
    await expect(page.getByText('La entrada quedó registrada.')).toBeVisible()

    await page.getByRole('button', { name: 'Salida', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Registrar salida' })
    await dialog.getByLabel('Artículo').selectOption({ label: 'Producto demo (QA-PROD-1)' })
    await dialog.getByLabel('Cantidad').fill('25')
    await dialog.getByRole('button', { name: 'Guardar salida' }).click()
    await expect(page.getByText(/Existencia insuficiente/)).toBeVisible()
    await dialog.getByLabel('Cantidad').fill('1')
    await dialog.getByRole('button', { name: 'Guardar salida' }).click()
    await expect(page.getByText('La salida quedó registrada.')).toBeVisible()

    await page.getByRole('button', { name: 'Ajuste', exact: true }).click()
    dialog = page.getByRole('dialog', { name: 'Ajustar por conteo' })
    await dialog.getByLabel('Artículo').selectOption({ label: 'Producto demo (QA-PROD-1)' })
    await dialog.getByLabel('Cantidad contada').fill('18')
    await dialog.getByRole('button', { name: 'Guardar ajuste' }).click()
    await expect(page.getByText('El ajuste por conteo quedó registrado.')).toBeVisible()

    await page.getByRole('button', { name: 'Kárdex de Producto demo', exact: true }).filter({ visible: true }).click()
    const kardex = page.getByRole('dialog', { name: 'Kárdex · Producto demo' })
    await expect(kardex.getByText('Existencia inicial')).toBeVisible()
    await expect(kardex.getByText('Merma: dañado')).toBeVisible()
    await expect(kardex.getByText('Ajuste por conteo')).toBeVisible()
    await expect(kardex.locator('tfoot')).toContainText('18')
    if (!isPhone(info)) await expectAccessible(page)
    await expectNoHorizontalOverflow(page)
    expect(errors).toEqual([])
  })

  test('transferencia: la nota empieza vacía y la salida conserva su motivo', async ({ page }) => {
    await login(page, 'multi')
    await page.goto('/inventario')
    // Abierta desde la vista de productos, la transferencia no debe proponer «Dañado» (quedaba en el kárdex).
    await page.getByRole('button', { name: 'Transferir', exact: true }).click()
    const transfer = page.getByRole('dialog', { name: 'Transferir entre almacenes' })
    await expect(transfer.getByLabel('Nota (opcional)')).toHaveValue('')
    await transfer.getByRole('button', { name: 'Cancelar' }).click()
    await page.getByRole('button', { name: 'Salida', exact: true }).click()
    await expect(
      page.getByRole('dialog', { name: 'Registrar salida' }).getByRole('textbox', { name: 'Motivo' }),
    ).toHaveValue('Dañado')
  })
})

test.describe('Reportes', () => {
  test('ventas del día con totales, impresión y exportación a Excel', async ({ page }) => {
    await login(page)
    await openCash(page)
    await sellServiceAndProducts(page)
    await page.getByRole('button', { name: /^Cobrar C\$250\.00/ }).click()
    await page.getByRole('dialog', { name: 'Venta registrada' }).getByRole('button', { name: 'Nueva venta' }).click()

    await page.goto('/reportes')
    await expect(page.getByText('Ventas netas')).toBeVisible()
    await expect(page.getByText('C$250.00').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByRole('region', { name: 'Por medio de pago' })).toContainText('Efectivo (demo)')
    await expect(page.getByRole('region', { name: 'Por técnico' })).toContainText('Técnico Demo A')
    await expectNoHorizontalOverflow(page)
    await expectAccessible(page)

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Excel' }).click()
    expect((await download).suggestedFilename()).toMatch(/^Reporte de ventas .*\.xlsx$/)

    await page.getByRole('radio', { name: 'Comisiones' }).click()
    await expect(page.getByRole('region', { name: 'Resumen por empleado' })).toContainText('Técnico Demo A')
    await page.getByRole('radio', { name: 'Inventario' }).click()
    await expect(page.getByRole('region', { name: 'Existencias por artículo' })).toContainText('Producto demo')
    await page.getByRole('radio', { name: 'Movimientos' }).click()
    await expect(page.getByRole('region', { name: 'Entradas, salidas, ventas y transferencias' })).toContainText(
      'Venta',
    )
  })
})
