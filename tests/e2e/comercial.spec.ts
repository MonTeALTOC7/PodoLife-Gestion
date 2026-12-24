import { expect, test } from '@playwright/test'
import { login, openCash } from './helpers'

/** Entrega comercial: una clínica con un almacén central. */
test('una sola clínica: ninguna pantalla pide ni repite sucursal o almacén', async ({ page }) => {
  await login(page)
  await openCash(page)
  for (const path of ['/', '/ventas', '/caja', '/gastos', '/agenda', '/inventario', '/compras', '/reportes']) {
    await page.goto(path)
    await expect(page.getByRole('main')).toBeVisible()
    // Se comprueba con los datos ya cargados, no sobre el esqueleto de carga.
    await page.waitForTimeout(600)
    await expect(page.getByRole('main').getByRole('status', { name: 'Cargando' })).toHaveCount(0)
    await expect(page.getByRole('main').getByText(/sucursal|todos los almacenes/i)).toHaveCount(0)
    await expect(page.getByRole('main').getByLabel(/^(Sucursal|Almacén)$/)).toHaveCount(0)
  }
  await page.goto('/configuracion/clinica')
  const sections = page.getByRole('navigation', { name: 'Secciones de configuración' })
  await expect(sections.getByRole('link', { name: 'Medios de pago' })).toBeVisible()
  await expect(sections.getByRole('link', { name: /Sucursales|Almacenes/ })).toHaveCount(0)
})

test('con más de una sede activa, la configuración lo advierte', async ({ page }) => {
  await login(page, 'multi')
  await page.goto('/configuracion/sucursales')
  await expect(page.getByText('La clínica trabaja con una sede y un almacén central')).toBeVisible()
})

test('un gasto sin fondos queda pendiente y se paga luego con otro medio', async ({ page }) => {
  await login(page)
  await openCash(page, '100')
  await page.goto('/gastos')
  await page.getByRole('button', { name: 'Registrar gasto' }).click()
  const dialog = page.getByRole('dialog', { name: 'Registrar gasto' })
  await dialog.getByRole('textbox', { name: /^Monto/ }).fill('300')
  await dialog.getByLabel('Categoría').fill('Servicios básicos')
  await dialog.getByLabel('Descripción').fill('Recibo ficticio de luz')
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog.getByRole('alert')).toContainText('No hay efectivo suficiente')
  await dialog.getByLabel('Queda pendiente').check()
  await dialog.getByRole('button', { name: 'Guardar como pendiente' }).click()
  await expect(dialog).toBeHidden()

  const pending = page.getByRole('list', { name: 'Gastos pendientes de pago' })
  await expect(pending).toContainText('Recibo ficticio de luz')
  await pending.getByRole('button', { name: 'Pagar' }).click()
  const pay = page.getByRole('dialog', { name: /^Pagar OB-/ })
  await pay.getByRole('button', { name: 'Pagar C$300.00' }).click()
  await expect(pay.getByRole('alert')).toContainText('No hay efectivo suficiente')
  await pay.getByLabel('Origen del dinero').selectOption({ label: 'Tarjeta (demo)' })
  await pay.getByLabel('Referencia').fill('V-123')
  await pay.getByRole('button', { name: 'Pagar C$300.00' }).click()
  await expect(pay).toBeHidden()
  await expect(pending).toHaveCount(0)
  await expect(page.getByText('Recibo ficticio de luz (OB-000001)').filter({ visible: true }).first()).toBeVisible()
})

test('el cobro se confirma a la vista y el comprobante se puede compartir', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (data: { text: string }) => {
        document.documentElement.dataset.shared = data.text
        return Promise.resolve()
      },
    })
  })
  await login(page)
  await openCash(page)
  await page.goto('/ventas')
  await page.getByRole('list', { name: 'Catálogo de venta' }).getByRole('button').first().click()
  await page.getByLabel('Atendido por').selectOption({ index: 1 })
  const total = (await page.getByTestId('pos-total').textContent())!
  await page.getByRole('button', { name: /^Cobrar C\$/ }).click()
  const done = page.getByRole('dialog', { name: 'Venta registrada' })
  await expect(done.getByRole('status')).toContainText(`Cobro de ${total} guardado`)
  await done.getByRole('button', { name: 'Compartir' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-shared', new RegExp(`TOTAL: ${total.replace('$', '\\$')}`))
})
