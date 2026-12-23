import { expect, test } from '@playwright/test'
import { expectNoHorizontalOverflow, login, openCash, QA_EMAIL, QA_PASSWORD, trackConsole } from './helpers'

/**
 * Cobro posterior con datos ficticios del escenario QA «demo» y reloj controlado: una atención
 * finalizada y dejada «para cobrar después» se cobra AL DÍA SIGUIENTE desde la cita, con la fecha
 * original intacta, la venta en el día del cobro, la caja de ese día cuadrada y sin cobros dobles.
 * Entre la atención y el cobro la tarifa sube: se sugiere y cobra la tarifa del día de la atención.
 */

const key = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua' }).format(d)
const DAY1 = key(new Date())
const DAY2 = (() => {
  const d = new Date(`${DAY1}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
})()
const at = (day: string) => new Date(`${day}T10:00:00-06:00`)
const fmt = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-NI', { timeZone: 'UTC', ...opts }).format(new Date(`${day}T12:00:00Z`))

test('cobrar después y cobrar al día siguiente desde la cita', async ({ page }) => {
  const errors = trackConsole(page)
  await page.clock.install({ time: at(DAY1) })
  await login(page)

  // Día 1: se atiende y se deja el cobro para después.
  await page.goto('/agenda?cita=qa-c4')
  const detail = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await detail.getByRole('button', { name: 'Iniciar atención' }).click()
  await expect(detail.getByText('En atención').first()).toBeVisible()
  await detail.getByRole('button', { name: 'Finalizar' }).click()
  await detail.getByRole('region', { name: 'Siguiente paso' }).getByRole('button', { name: 'Cobrar después' }).click()
  await expect(detail.getByText('Cobro pendiente', { exact: true })).toBeVisible()

  // Día 2: el Inicio la muestra entre los pendientes de días anteriores, con fecha y atraso.
  // La sesión inactiva de un día vence: se vuelve a ingresar SIN reiniciar el escenario QA.
  await page.clock.setSystemTime(at(DAY2))
  await page.goto('/')
  await page.getByLabel('Correo electrónico').fill(QA_EMAIL)
  await page.getByLabel(/^Contraseña/).fill(QA_PASSWORD)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toHaveCount(0)
  const previous = page.getByTestId('cobros-atrasados')
  await expect(page.getByRole('heading', { name: /De días anteriores/ })).toContainText('2')
  const link = previous.getByRole('link', {
    name: `Cobrar a Paciente Demo Uno, atención del ${fmt(DAY1, { day: 'numeric', month: 'long' })}`,
  })
  await expect(link).toHaveAttribute('href', '/ventas?cita=qa-c4')
  await expect(previous.getByText('Ayer')).toBeVisible()
  // La de la semilla (finalizada hace dos días, sin cobrar) sigue visible y destacada.
  await expect(previous.getByText('Hace 2 días')).toBeVisible()
  // Las atenciones de HOY no se mezclan: la lista del día no las incluye.
  await expect(page.getByTestId('cobros-pendientes')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  // Día 2: la tarifa del servicio sube a 150 desde hoy. La atención del día 1 se cobra a SU tarifa.
  await page.goto('/servicios')
  await page.getByRole('button', { name: 'Editar Servicio demo con tarifa' }).filter({ visible: true }).first().click()
  const editor = page.getByRole('dialog', { name: 'Editar Servicio demo con tarifa' })
  await editor.getByLabel('Tarifa (C$)').fill('150')
  await expect(editor.getByLabel('Vigente desde')).toHaveValue(DAY2)
  await editor.getByRole('button', { name: 'Guardar' }).click()
  await expect(editor).toHaveCount(0)

  // La cita conserva su fecha y se marca atrasada; se cobra desde ella.
  await openCash(page, '200')
  await page.goto(`/agenda?fecha=${DAY1}&cita=qa-c4`)
  const old = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await expect(old.getByText('Cobro pendiente', { exact: true })).toBeVisible()
  await expect(old.getByText('Atrasado 1 día')).toBeVisible()
  await expect(old.getByText(/09:00/).first()).toBeVisible()
  await old.getByRole('button', { name: 'Cobrar', exact: true }).click()
  await expect(page).toHaveURL(/\/ventas$/)
  await expect(
    page.getByText(`Cobro de la atención del ${fmt(DAY1, { day: 'numeric', month: 'short' })}`),
  ).toBeVisible()
  await expect(page.getByTestId('pos-total')).toHaveText('C$100.00')
  const day1Short = fmt(DAY1, { day: 'numeric', month: 'short' })
  await expect(page.getByTestId('tarifa-atencion')).toHaveText(
    `Tarifa del ${day1Short}: C$100.00 · vigente hoy C$150.00`,
  )
  await expect(page.getByTestId('tarifa-sin-historial')).toHaveCount(0)
  await page.getByLabel('Efectivo recibido').fill('100')
  await page.getByRole('button', { name: /^Cobrar C\$100\.00/ }).click()
  const receipt = page.getByRole('dialog', { name: 'Venta registrada' })
  await expect(receipt.getByText('Comprobante interno · no válido como factura fiscal')).toBeVisible()
  await receipt.getByRole('button', { name: 'Nueva venta' }).click()

  // Ya cobrada: sale de los pendientes, la cita la muestra cobrada y no admite otro cobro.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /De días anteriores/ })).toContainText('1')
  await expect(page.getByTestId('cobros-atrasados').locator('a[href="/ventas?cita=qa-c4"]')).toHaveCount(0)
  await page.goto(`/agenda?fecha=${DAY1}&cita=qa-c4`)
  const done = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
  await expect(done.getByText('Cobrada', { exact: true })).toBeVisible()
  await expect(done.getByRole('button', { name: /^Cobrar/ })).toHaveCount(0)
  await page.goto('/ventas?cita=qa-c4')
  await expect(page.getByText(/ya fue cobrada/)).toBeVisible()

  // Expediente: la atención ya cobrada deja de figurar; la de la semilla sigue pendiente y se cobra desde ahí.
  await page.goto('/pacientes/qa-pt1')
  const pendingRegion = page.getByRole('region', { name: 'Cobros pendientes' })
  await expect(pendingRegion.getByRole('link', { name: /^Cobrar la atención del / })).toHaveCount(1)
  await expect(pendingRegion.locator('a[href="/ventas?cita=qa-c1"]')).toBeVisible()
  await expect(pendingRegion.getByText('Atrasado 2 días')).toBeVisible()
  await expectNoHorizontalOverflow(page)

  // La venta es del día del cobro (historial de hoy) y la caja de hoy cuadra: 200 + 100.
  await page.goto('/ventas?vista=historial')
  await expect(page.getByText('Paciente Demo Uno').filter({ visible: true }).first()).toBeVisible()
  await page.goto('/caja')
  await page.getByRole('button', { name: 'Arqueo y cierre' }).click()
  const close = page.getByRole('dialog', { name: /^Arqueo y cierre/ })
  await expect(close).toContainText('Efectivo esperado')
  await expect(close).toContainText('C$300.00')
  await close.getByLabel('Efectivo contado').fill('300')
  await close.getByRole('button', { name: 'Registrar conteo' }).click()
  await close.getByRole('button', { name: 'Cerrar caja' }).click()
  await expect(page.getByText('La caja está cerrada')).toBeVisible()
  expect(errors).toEqual([])
})
