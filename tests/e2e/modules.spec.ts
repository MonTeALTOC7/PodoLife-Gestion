import { expect, test } from '@playwright/test'
import { isPhone, login } from './helpers'

test.describe('Acciones rápidas y estados', () => {
  test('«Nuevo» abre el registro de la cita', async ({ page }) => {
    await login(page)
    await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
    await page.getByRole('button', { name: 'Nuevo' }).click()
    await page.getByRole('menuitem', { name: /Nueva cita/ }).click()
    await expect(page).toHaveURL(/\/agenda\?nuevo=cita$/)
    const dialog = page.getByRole('dialog', { name: 'Nueva cita' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(/\/agenda$/)
  })

  test('la agenda navega entre fechas y vistas (columnas por técnico; lista en el teléfono)', async ({
    page,
  }, info) => {
    await login(page)
    await page.goto('/agenda?fecha=2026-12-20')
    const range = page.getByTestId('agenda-range')
    await expect(range).toHaveText('domingo, 20 de diciembre de 2026')
    if (isPhone(info))
      await expect(page.getByTestId('agenda-lista').or(page.getByText('No hay citas este día'))).toBeVisible()
    else await expect(page.getByTestId('agenda-day')).toContainText('Técnico Demo A')
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(range).toHaveText('lunes, 21 de diciembre de 2026')
    await page.getByRole('radio', { name: 'Semana' }).click()
    await expect(page.getByTestId('agenda-week')).toBeVisible()
    await expect(range).toContainText('21 dic')
    await page.getByRole('radio', { name: 'Mes' }).click()
    await expect(range).toHaveText('diciembre de 2026')
    await page.getByRole('button', { name: 'jueves, 31 de diciembre' }).click()
    await expect(range).toHaveText('jueves, 31 de diciembre de 2026')
    await expect(page.getByRole('button', { name: 'Nueva cita', exact: true })).toBeEnabled()
  })

  test('el inicio muestra el día y, a pedido, el resumen por período (sin ventas: C$ 0)', async ({ page }) => {
    await login(page)
    await expect(page.getByTestId('citas-hoy').getByRole('link')).toHaveCount(3)
    await expect(page.getByTestId('estado-caja')).toContainText('Cerrada')
    await page.getByRole('button', { name: 'Resumen de la semana y el mes' }).click()
    await expect(page.getByTestId('period-range')).toBeVisible()
    const today = await page.getByTestId('period-range').textContent()
    await page.getByRole('radio', { name: 'Mes' }).click()
    await expect(page.getByTestId('period-range')).not.toHaveText(today ?? '')
    await expect(page.getByTestId('indicador-ventas')).toContainText('0 venta(s)')
    await expect(page.getByTestId('indicador-gastos')).toContainText('C$0.00')
    await expect(page.getByTestId('setup-progress')).toHaveText('9/10')
  })

  test('filtra catálogos por búsqueda, tipo y estado', async ({ page }) => {
    await login(page)
    await page.goto('/servicios')
    await expect(page.getByText('Servicio demo con tarifa').filter({ visible: true }).first()).toBeVisible()
    await page.getByRole('searchbox', { name: 'Buscar servicio' }).fill('sin tarifa')
    await expect(page.getByText('Servicio demo con tarifa')).toHaveCount(0)
    await expect(page.getByText('Servicio demo sin tarifa').filter({ visible: true }).first()).toBeVisible()
    await page.getByRole('searchbox', { name: 'Buscar servicio' }).fill('')
    await page.getByRole('radio', { name: 'Inactivos' }).click()
    await expect(page.getByText('Servicio demo inactivo').filter({ visible: true }).first()).toBeVisible()

    await page.goto('/inventario')
    await expect(page.getByText('Producto demo sin precio').filter({ visible: true }).first()).toBeVisible()
    await page.getByRole('radio', { name: 'Insumos' }).click()
    await expect(page.getByText('Suministro demo').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('Producto demo sin precio')).toHaveCount(0)
  })
})

test.describe('Datos vacíos y errores', () => {
  test('sin datos: estados vacíos útiles y progreso real', async ({ page }) => {
    await login(page, 'vacio')
    await expect(page.getByTestId('setup-progress')).toHaveText('0/10')
    await page.goto('/servicios')
    await expect(page.getByText('Aún no hay servicios en el catálogo')).toBeVisible()
    await page.goto('/agenda')
    await expect(page.getByText('No hay técnicos activos', { exact: true })).toBeVisible()
    await page.goto('/configuracion/almacenes')
    await expect(page.getByText('Primero registre una sucursal activa')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Agregar' })).toBeDisabled()
    await page.goto('/configuracion/carga-inicial')
    await expect(page.getByText('Todavía no hay cargas registradas')).toBeVisible()
  })

  test('error de conexión: mensaje claro, reintento y estado visible', async ({ page }) => {
    await login(page, 'error')
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'error')
    await page.goto('/personal')
    await expect(page.getByText('No se pudieron cargar los datos')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('No hay conexión con el servidor.', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  })

  test('sin red del dispositivo: estado «Sin conexión»', async ({ page, context }) => {
    await login(page)
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'online')
    await context.setOffline(true)
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'offline')
    await context.setOffline(false)
    await expect(page.getByTestId('connection-status')).not.toHaveAttribute('data-state', 'offline')
  })
})
