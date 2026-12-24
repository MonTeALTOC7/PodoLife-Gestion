import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, type TestInfo } from '@playwright/test'

export const QA_EMAIL = 'admin@qa.podolife.test'
export const QA_PASSWORD = 'qa-podolife'

export const isPhone = (info: TestInfo) => info.project.name === 'telefono'
export const isDesktop = (info: TestInfo) => info.project.name === 'escritorio'

/** Ingresa con la cuenta de QA. `scenario` reinicia los datos ficticios (demo | multi | vacio | error). */
export async function login(page: Page, scenario: 'demo' | 'multi' | 'vacio' | 'error' = 'demo', email = QA_EMAIL) {
  await page.goto(`/?qa=${scenario}`)
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible()
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel(/^Contraseña/).fill(QA_PASSWORD)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  // Esperar a que termine el ingreso antes de navegar.
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toHaveCount(0)
}

/** Registra errores de consola y excepciones no controladas. */
export function trackConsole(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

/** Sección del menú principal de cada pantalla. */
const SECTION_OF: Record<string, string> = {
  Inicio: 'Inicio',
  Agenda: 'Agenda',
  Pacientes: 'Agenda',
  Servicios: 'Agenda',
  Ventas: 'Caja y ventas',
  Caja: 'Caja y ventas',
  Gastos: 'Caja y ventas',
  Inventario: 'Inventario',
  Compras: 'Inventario',
  Personal: 'Personal',
  Planilla: 'Personal',
  Reportes: 'Reportes',
  Configuración: 'Configuración',
}

/**
 * Navega a una pantalla como lo haría el personal: en el teléfono, con «Más»; en tablet y
 * computadora, con la sección del menú lateral y, si hace falta, su pestaña.
 */
export async function openModule(page: Page, info: TestInfo, label: string) {
  if (isPhone(info)) {
    await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: 'Más' }).click()
    await page
      .getByRole('dialog', { name: 'Menú de módulos' })
      .getByRole('link', { name: new RegExp(`^${label}`) })
      .click()
    return
  }
  const section = SECTION_OF[label] ?? label
  await page
    .getByRole('complementary', { name: 'Barra lateral' })
    .getByRole('link', { name: section, exact: true })
    .click()
  const tabs = page.getByRole('navigation', { name: `Pantallas de ${section}` })
  if (section !== label || (await tabs.count()) > 0) {
    const tab = tabs.getByRole('link', { name: label, exact: true })
    if (!(await tab.getAttribute('aria-current'))) await tab.click()
  }
}

export async function expectAccessible(page: Page) {
  // Medir con los colores finales: las animaciones de entrada (opacidad) falsean el contraste.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.nodes
        .map((n) => n.target.join(' '))
        .slice(0, 3)
        .join(' | ')}`,
  )
  expect(summary, summary.join('\n')).toEqual([])
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
}

/** Abre la caja de la sucursal principal (el efectivo exige caja abierta). */
export async function openCash(page: Page, amount = '0') {
  await page.goto('/caja')
  await page.getByRole('button', { name: 'Abrir caja' }).click()
  const dialog = page.getByRole('dialog', { name: /Abrir caja/ })
  await dialog.getByLabel('Fondo inicial en efectivo').fill(amount)
  await dialog.getByRole('button', { name: 'Abrir caja' }).click()
  await expect(page.getByText('Abierta', { exact: true })).toBeVisible()
}
