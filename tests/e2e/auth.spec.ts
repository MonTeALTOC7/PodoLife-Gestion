import { expect, test } from '@playwright/test'
import { QA_EMAIL, login, trackConsole } from './helpers'

test.describe('Acceso', () => {
  test('redirige al ingreso y conserva la ruta solicitada', async ({ page }) => {
    await page.goto('/?qa=demo')
    await page.goto('/inventario')
    await expect(page).toHaveURL(/\/ingresar$/)
    await page.getByLabel('Correo electrónico').fill(QA_EMAIL)
    await page.getByLabel(/^Contraseña/).fill('qa-podolife')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page).toHaveURL(/\/inventario$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible()
  })

  test('muestra error con credenciales incorrectas', async ({ page }) => {
    await page.goto('/?qa=demo')
    await page.getByLabel('Correo electrónico').fill(QA_EMAIL)
    await page.getByLabel(/^Contraseña/).fill('incorrecta')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByRole('alert')).toContainText('Correo o contraseña incorrectos.')
  })

  test('ingresa, mantiene la sesión al recargar y cierra sesión', async ({ page }) => {
    const errors = trackConsole(page)
    await login(page)
    await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
    await page.goto('/configuracion/cuenta')
    await page.getByRole('main').getByRole('button', { name: 'Cerrar sesión', exact: true }).click()
    await expect(page).toHaveURL(/\/ingresar$/)
    expect(errors).toEqual([])
  })

  test('bloquea una cuenta autenticada sin autorización', async ({ page }) => {
    await login(page, 'demo', 'sinacceso@qa.podolife.test')
    await expect(page.getByRole('heading', { name: 'Acceso no autorizado' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Menú principal' })).toHaveCount(0)
  })
})
