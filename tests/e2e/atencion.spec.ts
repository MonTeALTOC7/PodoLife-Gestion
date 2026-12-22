import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, login, openCash, trackConsole } from './helpers'

/**
 * Cierre de la atención con datos ficticios del escenario QA «demo»: cobrar ahora o después,
 * próxima cita precargada sin avisos duplicados y acceso desde el expediente.
 */

/** Martes, al menos una semana después de hoy (día laborable de los técnicos demo). */
function nextTuesday(): string {
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua' }).format(new Date())
  const d = new Date(`${key}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 7)
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

async function finish(page: Page) {
  await page.goto('/agenda?cita=qa-c4')
  const detail = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await detail.getByRole('button', { name: 'Iniciar atención' }).click()
  await expect(detail.getByText('En atención').first()).toBeVisible()
  await detail.getByRole('button', { name: 'Finalizar' }).click()
  await expect(detail.getByText('Finalizada').first()).toBeVisible()
  return detail
}

test('cobrar después: queda pendiente y se agenda la próxima cita precargada', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page)
  const detail = await finish(page)
  const next = detail.getByRole('region', { name: 'Siguiente paso' })
  await expect(next.getByRole('button', { name: 'Cobrar ahora' })).toBeVisible()
  // Mientras se decide el cobro no se repite el botón general «Cobrar».
  await expect(detail.getByRole('button', { name: 'Cobrar', exact: true })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  await expectAccessible(page)

  await next.getByRole('button', { name: 'Cobrar después' }).click()
  await expect(detail.getByText('Cobro pendiente', { exact: true })).toBeVisible()
  await expect(next.getByText(/El cobro queda pendiente/)).toBeVisible()
  await expect(detail.getByRole('button', { name: 'Cobrar', exact: true })).toBeVisible()

  // Próxima cita: paciente, servicio y técnico vienen precargados.
  await next.getByRole('link', { name: 'Agendar próxima cita' }).click()
  const dialog = page.getByRole('dialog', { name: 'Próxima cita de seguimiento' })
  await expect(dialog.getByText(/la atención anterior queda en el historial/)).toBeVisible()
  await expect(dialog.getByText('Paciente Demo Uno')).toBeVisible()
  await expect(dialog.getByLabel('Servicio')).not.toHaveValue('')
  await expect(dialog.getByLabel('Técnico')).not.toHaveValue('')
  await dialog.getByLabel('Fecha').fill(nextTuesday())
  await dialog.getByRole('textbox', { name: 'Hora' }).fill('10:00')
  await dialog.getByRole('button', { name: 'Agendar', exact: true }).click()
  await expect(page.getByText('Cita agendada').first()).toBeVisible()
  // La URL ya no conserva los datos precargados ni los filtros de la agenda.
  await expect(page).not.toHaveURL(/seguimiento|tecnico_cita|nuevo=/)

  // El Inicio lo muestra como cobro pendiente y la atención sigue en el historial.
  await page.goto('/')
  await expect(page.getByTestId('cobros-pendientes')).toContainText('Paciente Demo Uno')
  await page.goto('/pacientes/qa-pt1')
  await expect(page.getByText('Próxima cita', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Nueva cita de seguimiento' })).toBeVisible()
  await expect(page.getByText('Atenciones finalizadas').locator('..')).toContainText('2')
  expect(errors).toEqual([])
})

test('cobrar ahora: abre el cobro precargado y ofrece una sola vez la próxima cita', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page)
  await openCash(page)
  const detail = await finish(page)
  await detail.getByRole('region', { name: 'Siguiente paso' }).getByRole('button', { name: 'Cobrar ahora' }).click()
  await expect(page).toHaveURL(/\/ventas$/)
  await expect(page.getByText('Cobro de la cita de hoy')).toBeVisible()
  await expect(page.getByTestId('pos-total')).toHaveText('C$100.00')
  await page.getByLabel('Efectivo recibido').fill('100')
  await page.getByRole('button', { name: /^Cobrar C\$100\.00/ }).click()
  const receipt = page.getByRole('dialog', { name: 'Venta registrada' })
  await expect(receipt.getByText('Comprobante interno · no válido como factura fiscal')).toBeVisible()
  await receipt.getByRole('link', { name: 'Agendar próxima cita' }).click()
  const dialog = page.getByRole('dialog', { name: 'Próxima cita de seguimiento' })
  await expect(dialog.getByText('Paciente Demo Uno')).toBeVisible()
  await dialog.getByLabel('Fecha').fill(nextTuesday())
  await dialog.getByRole('textbox', { name: 'Hora' }).fill('11:00')
  await dialog.getByRole('button', { name: 'Agendar', exact: true }).click()
  await expect(page.getByText('Cita agendada').first()).toBeVisible()

  // La atención ya cobrada no vuelve a ofrecer cobro ni otra próxima cita.
  await page.goto('/agenda?cita=qa-c4')
  const charged = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await expect(charged.getByText('Cobrada', { exact: true })).toBeVisible()
  await expect(charged.getByRole('button', { name: /Cobrar/ })).toHaveCount(0)
  await expect(charged.getByRole('button', { name: 'Cita de seguimiento' })).toBeVisible()
  expect(errors).toEqual([])
})
