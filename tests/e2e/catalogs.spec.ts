import { expect, test } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, login } from './helpers'

/**
 * Campos que la fuente no trae o trae contradictorios: quedan identificados, son editables y se resuelven al guardar.
 * Datos ficticios del escenario QA «demo».
 */
test.describe('Catálogos precargados y pendientes', () => {
  test('el inicio avisa de los pendientes y la lista los agrupa', async ({ page }) => {
    await login(page)
    await expect(page.getByText('Catálogos por completar')).toBeVisible()
    await page.getByRole('link', { name: 'Revisar pendientes' }).click()
    await expect(page).toHaveURL(/\/configuracion\/pendientes$/)
    await expect(page.getByTestId('review-summary')).toContainText('7 pendiente(s) · 0 resuelto(s)')
    await expect(page.getByTestId('review-flag')).toHaveCount(7)
    await expect(page.getByText('Valores en la fuente: C$50.00 / C$90.00')).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await expectAccessible(page)
  })

  test('precio contradictorio: se identifica, no se elige solo y se resuelve con un valor observado', async ({
    page,
  }) => {
    await login(page)
    await page.goto('/inventario')
    await expect(
      page
        .getByText(/^Conflicto: /)
        .filter({ visible: true })
        .first(),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Editar Producto demo sin precio' }).filter({ visible: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Editar Producto demo sin precio' })
    const price = dialog.getByLabel(/^Precio de venta/)
    await expect(price).toHaveValue('')
    await expect(dialog.getByTestId('flag-sale_price')).toContainText('Precios contradictorios')
    await expectAccessible(page)
    await dialog.getByRole('button', { name: /Usar C\$90/ }).click()
    await expect(price).toHaveValue('90')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Artículo guardado')).toBeVisible()
    await expect(dialog).toHaveCount(0)

    await page.goto('/configuracion/pendientes')
    await expect(page.getByTestId('review-summary')).toContainText('6 pendiente(s) · 1 resuelto(s)')
  })

  test('enlace directo de «Completar» abre el editor y valida la base salarial', async ({ page }) => {
    await login(page)
    await page.goto('/configuracion/pendientes')
    const row = page.getByTestId('review-flag').filter({ hasText: 'Técnico Demo B' })
    await row.getByRole('link', { name: 'Completar' }).click()
    await expect(page).toHaveURL(/\/personal\?editar=/)
    const dialog = page.getByRole('dialog', { name: 'Editar Técnico Demo B' })
    await expect(dialog.getByTestId('flag-monthly_base_salary')).toBeVisible()
    const salary = dialog.getByLabel(/^Salario mensual base/)
    await salary.fill('-5')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog.getByText('Importe no válido: use números con hasta 2 decimales.')).toBeVisible()
    await salary.fill('8000')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Personal guardado')).toBeVisible()

    await page.goto('/configuracion/pendientes')
    await expect(page.getByTestId('review-flag').filter({ hasText: 'Técnico Demo B' })).toHaveCount(0)
  })

  test('regla de comisión configurable: porcentaje validado y pendiente resuelto', async ({ page }) => {
    await login(page)
    await page.goto('/configuracion/comisiones')
    await expect(page.getByTestId('commission-pending')).toContainText('porcentajes distintos')
    await page.getByRole('button', { name: 'Agregar', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Agregar regla de comisión' })
    await dialog.getByLabel(/^Nombre/).fill('Comisión QA por servicios')
    await dialog.getByLabel(/^Aplica a/).selectOption('servicio')
    await dialog.getByLabel(/^Porcentaje/).fill('150')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog.getByText(/entre 0 y 100/)).toBeVisible()
    await dialog.getByLabel(/^Porcentaje/).fill('40')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Regla de comisión guardada')).toBeVisible()
    await expect(page.getByText('Comisión QA por servicios').filter({ visible: true }).first()).toBeVisible()
    // Queda solo la propuesta inactiva de equipo, que se confirma al activarla.
    await expect(page.getByTestId('commission-pending')).toHaveCount(1)
    await expect(page.getByTestId('commission-pending')).toContainText('propuesta inactiva')
    await expect(
      page.getByText('Propuesta de la fuente: confirmar base y activar').filter({ visible: true }),
    ).toHaveCount(1)
    await page.getByRole('button', { name: 'Editar Comisión demo de equipo' }).filter({ visible: true }).click()
    const team = page.getByRole('dialog', { name: 'Editar Comisión demo de equipo' })
    await team.getByRole('switch', { name: 'Activa' }).click()
    await team.getByRole('button', { name: 'Guardar' }).click()
    await expect(team).toHaveCount(0)
    await expect(page.getByTestId('commission-pending')).toHaveCount(0)
    await expectNoHorizontalOverflow(page)
  })

  test('«Marcar revisado» confirma el valor actual sin modificarlo', async ({ page }) => {
    await login(page)
    await page.goto('/configuracion/pendientes')
    const row = page.getByTestId('review-flag').filter({ hasText: 'Divisor diario de salario' })
    await row.getByRole('button', { name: 'Marcar revisado' }).click()
    await expect(page.getByText('Marcado como revisado')).toBeVisible()
    await expect(page.getByTestId('review-summary')).toContainText('6 pendiente(s) · 1 resuelto(s)')
  })
})
