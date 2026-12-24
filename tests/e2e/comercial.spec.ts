import { expect, test } from '@playwright/test'
import { login, openCash } from './helpers'

/** Entrega comercial: una clínica con un almacén central. */
test('una sola clínica: ninguna pantalla pide ni repite sucursal o almacén', async ({ page }) => {
  await login(page)
  await openCash(page)
  for (const path of ['/', '/ventas', '/caja', '/gastos', '/agenda', '/inventario', '/compras', '/reportes']) {
    await page.goto(path)
    await expect(page.getByRole('main')).toBeVisible()
    await expect(page.getByRole('main').getByRole('progressbar')).toHaveCount(0)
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
