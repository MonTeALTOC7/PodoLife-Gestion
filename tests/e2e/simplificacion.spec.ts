import { expect, test } from '@playwright/test'
import {
  expectAccessible,
  expectNoHorizontalOverflow,
  isPhone,
  login,
  openCash,
  openModule,
  trackConsole,
} from './helpers'

/**
 * Operación simplificada con datos ficticios del escenario QA «demo»: menú por secciones,
 * Inicio operativo y el recorrido Cita → Atención → Cobro → Comprobante → Caja sin dobles registros.
 */

test('menú por secciones: pestañas, sección activa, regreso y rutas conservadas', async ({ page }, info) => {
  const errors = trackConsole(page)
  await login(page)
  await expect(page.getByRole('heading', { name: 'Citas de hoy' })).toBeVisible()
  if (isPhone(info)) {
    const bar = page.getByRole('navigation', { name: 'Navegación principal' })
    await expect(bar.getByRole('link')).toHaveText(['Inicio', 'Agenda', 'Cobrar', 'Pacientes'])
    await bar.getByRole('link', { name: 'Cobrar' }).click()
    await expect(page).toHaveURL(/\/ventas$/)
  } else {
    const menu = page.getByRole('navigation', { name: 'Menú principal' })
    await expect(menu.getByRole('link')).toHaveCount(6)
    await menu.getByRole('link', { name: 'Caja y ventas' }).click()
    await expect(page).toHaveURL(/\/ventas$/)
  }
  const tabs = page.getByRole('navigation', { name: 'Pantallas de Caja y ventas' })
  await expect(tabs.getByRole('link')).toHaveText(['Ventas', 'Caja', 'Gastos'])
  await tabs.getByRole('link', { name: 'Gastos' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gastos')
  await expectNoHorizontalOverflow(page)
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Volver' }).click()
  await expect(page).toHaveURL(/\/ventas$/)

  // Las rutas anteriores siguen funcionando directamente.
  for (const path of ['/caja', '/compras', '/planilla', '/servicios']) {
    await page.goto(path)
    await expect(page.getByRole('status', { name: 'Cargando' })).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
  // Configuración queda como acceso secundario.
  await openModule(page, info, 'Configuración')
  await expect(page).toHaveURL(/\/configuracion/)
  expect(errors).toEqual([])
})

test('cita → atención → cobro → comprobante → caja, sin volver a cargar datos', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page)
  await openCash(page)

  // Atención desde la propia cita.
  await page.goto('/agenda?cita=qa-c4')
  const detail = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await detail.getByRole('button', { name: 'Iniciar atención' }).click()
  await expect(detail.getByText('En atención').first()).toBeVisible()
  await detail.getByRole('button', { name: 'Finalizar' }).click()
  await expect(detail.getByText('Finalizada').first()).toBeVisible()

  // El Inicio la muestra como cobro pendiente.
  await page.goto('/')
  const pending = page.getByTestId('cobros-pendientes')
  await expect(pending).toContainText('Paciente Demo Uno')

  // «Cobrar» desde la cita carga paciente, servicio, técnico y precio.
  await page.goto('/agenda?cita=qa-c4')
  await page.getByRole('dialog', { name: 'Paciente Demo Uno' }).getByRole('button', { name: 'Cobrar' }).click()
  await expect(page).toHaveURL(/\/ventas$/)
  await expect(page.getByText('Cobro de la cita de hoy')).toBeVisible()
  await expect(page.getByLabel('Atendido por')).toHaveValue(/.+/)
  await expect(page.getByTestId('pos-total')).toHaveText('C$100.00')
  await page.getByLabel('Efectivo recibido').fill('100')
  await page.getByRole('button', { name: /^Cobrar C\$100\.00/ }).click()
  const receipt = page.getByRole('dialog', { name: 'Venta registrada' })
  await expect(receipt.getByText('Comprobante interno · no válido como factura fiscal')).toBeVisible()
  await receipt.getByRole('button', { name: 'Nueva venta' }).click()

  // La cita queda cobrada: desaparece de pendientes; la venta y la caja se actualizan solas.
  await page.goto('/')
  await expect(page.getByText('Todas las atenciones de hoy están cobradas.')).toBeVisible()
  await expect(page.getByTestId('ventas-hoy')).toContainText('C$100.00')
  await expect(page.getByTestId('citas-hoy').getByRole('link', { name: /Paciente Demo Uno/ })).toContainText('Cobrada')
  await expect(page.getByTestId('estado-caja')).toContainText('Abierta')
  await page.goto('/agenda?cita=qa-c4')
  const charged = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await expect(charged.getByText('Cobrada')).toBeVisible()
  await expect(charged.getByRole('button', { name: 'Cobrar' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('Inicio: accesos inmediatos abren el formulario correspondiente', async ({ page }) => {
  await login(page)
  const actions = page.getByRole('navigation', { name: 'Acciones principales' })
  await expect(actions.getByRole('link')).toHaveText(['Nueva cita', 'Cobrar', 'Registrar gasto'])
  await expectAccessible(page)
  await actions.getByRole('link', { name: 'Registrar gasto' }).click()
  await expect(page.getByRole('dialog', { name: /Registrar gasto/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/gastos$/)
  await page.goto('/')
  await actions.getByRole('link', { name: 'Nueva cita' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nueva cita' })
  await expect(dialog).toBeVisible()
  // Lo esencial a la vista; duración, canal y notas solo a pedido.
  await expect(dialog.getByLabel('Duración (min)')).toHaveCount(0)
  await expect(dialog.getByLabel('Canal')).toHaveCount(0)
  await dialog.getByRole('button', { name: /Más opciones/ }).click()
  await expect(dialog.getByLabel('Duración (min)')).toBeVisible()
  await expect(dialog.getByLabel('Canal')).toBeVisible()
})
