import { expect, test } from '@playwright/test'
import {
  expectAccessible,
  expectNoHorizontalOverflow,
  isDesktop,
  isPhone,
  login,
  openModule,
  trackConsole,
} from './helpers'

const MODULES: [label: string, path: RegExp][] = [
  ['Agenda', /\/agenda$/],
  ['Pacientes', /\/pacientes$/],
  ['Servicios', /\/servicios$/],
  ['Ventas', /\/ventas$/],
  ['Caja', /\/caja$/],
  ['Inventario', /\/inventario$/],
  ['Compras', /\/compras$/],
  ['Gastos', /\/gastos$/],
  ['Personal', /\/personal$/],
  ['Planilla', /\/planilla$/],
  ['Reportes', /\/reportes$/],
  ['Configuración', /\/configuracion\/clinica$/],
  ['Inicio', /\/$/],
]

test('navega por todos los módulos sin errores, sin desbordes y con accesibilidad', async ({ page }, info) => {
  test.slow()
  const errors = trackConsole(page)
  await login(page)
  await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
  await expectAccessible(page)

  for (const [label, url] of MODULES) {
    await openModule(page, info, label)
    await expect(page).toHaveURL(url)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(label === 'Inicio' ? /Buen(os|as)/ : label)
    await expect(page.getByRole('status', { name: 'Cargando' })).toHaveCount(0)
    await expectNoHorizontalOverflow(page)
    // Accesibilidad completa en escritorio; en otros tamaños se verifica una muestra.
    if (isDesktop(info) || ['Agenda', 'Configuración', 'Servicios'].includes(label)) await expectAccessible(page)
  }
  expect(errors).toEqual([])
})

test('adapta la navegación al dispositivo', async ({ page }, info) => {
  await login(page)
  await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
  const tabBar = page.getByRole('navigation', { name: 'Navegación principal' })
  const sidebar = page.getByRole('complementary', { name: 'Barra lateral' })
  if (isPhone(info)) {
    await expect(tabBar).toBeVisible()
    await expect(sidebar).toBeHidden()
    await tabBar.getByRole('link', { name: 'Agenda' }).click()
    await expect(page).toHaveURL(/\/agenda/)
  } else {
    await expect(tabBar).toBeHidden()
    await expect(sidebar).toBeVisible()
    const box = await sidebar.boundingBox()
    if (isDesktop(info)) expect(box!.width).toBeGreaterThan(200)
    else expect(box!.width).toBeLessThan(100) // tablet: menú compacto
    await page.getByRole('button', { name: /(Expandir|Contraer) menú lateral/ }).click()
    await expect.poll(async () => Math.abs((await sidebar.boundingBox())!.width - box!.width)).toBeGreaterThan(100)
  }
})

test('conserva la marca: muestra el logo oficial o, si falta, solo el nombre en texto', async ({ page }) => {
  await login(page)
  await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
  const logo = page.getByTestId('brand-logo')
  if ((await logo.count()) > 0) {
    await expect(logo.first()).toHaveAttribute('src', /brand\/podolife-logo\./)
  } else {
    await expect(page.getByTestId('brand-wordmark').first()).toBeAttached()
  }
})

test('muestra página no encontrada para rutas inexistentes', async ({ page }) => {
  await login(page)
  await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
  await page.goto('/no-existe')
  await expect(page.getByText('Página no encontrada')).toBeVisible()
  await page.getByRole('link', { name: 'Volver al inicio' }).click()
  await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
})

test.describe('teclado', () => {
  test.skip(({ isMobile }) => isMobile, 'Atajos de teclado: escritorio y tablet')

  test('Ctrl+K abre la búsqueda y navega con Enter', async ({ page }) => {
    await login(page)
    await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
    await page.keyboard.press('Control+k')
    const search = page.getByRole('combobox', { name: 'Buscar' })
    await expect(search).toBeFocused()
    await search.fill('kardex')
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/inventario$/)
  })

  test('atajos «g + tecla», «?» y «n»', async ({ page }) => {
    await login(page)
    await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
    await page.keyboard.press('g')
    await page.keyboard.press('a')
    await expect(page).toHaveURL(/\/agenda$/)
    await page.keyboard.press('Shift+?')
    await expect(page.getByRole('dialog', { name: 'Atajos de teclado' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Atajos de teclado' })).toBeHidden()
    await page.keyboard.press('n')
    await expect(page.getByRole('menuitem', { name: /Nueva cita/ })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
  })
})
