import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, isPhone, login, trackConsole } from './helpers'

/** Fecha (AAAA-MM-DD) de la clínica, desplazada `days` y ajustada al siguiente `weekday` (1 = lunes). */
function clinicDay(days: number, weekday?: number): string {
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua' }).format(new Date())
  const d = new Date(`${key}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  if (weekday) while (((d.getUTCDay() + 6) % 7) + 1 !== weekday) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

async function newAppointment(page: Page, date: string, time: string, patient: RegExp | string) {
  await page.goto(`/agenda?fecha=${date}`)
  await page.getByRole('button', { name: 'Nueva cita', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Nueva cita' })
  await dialog.getByRole('searchbox', { name: 'Buscar paciente' }).fill(typeof patient === 'string' ? patient : 'Demo')
  await dialog.getByRole('list', { name: 'Pacientes encontrados' }).getByRole('button', { name: patient }).click()
  await dialog.getByLabel('Servicio').selectOption({ label: 'Servicio demo con tarifa · 45 min' })
  await dialog.getByLabel('Técnico').selectOption({ label: 'Técnico Demo A' })
  await dialog.getByLabel('Fecha').fill(date)
  await dialog.getByRole('textbox', { name: 'Hora' }).fill(time)
  return dialog
}

test.describe('Pacientes', () => {
  test('registra, busca, edita y consulta el historial', async ({ page }) => {
    const errors = trackConsole(page)
    await login(page)
    await page.goto('/pacientes')
    await expect(page.getByRole('heading', { name: 'Pacientes', level: 1 })).toBeVisible()
    await page.getByRole('button', { name: 'Registrar paciente' }).first().click()
    const editor = page.getByRole('dialog', { name: 'Registrar paciente' })
    await editor.getByRole('button', { name: 'Guardar' }).click()
    await expect(editor.getByText(/nombre/i).first()).toBeVisible()
    await editor.getByLabel('Nombre completo').fill('Paciente Prueba E2E')
    await editor.getByLabel('Teléfono', { exact: true }).fill('8888-7777')
    await editor.getByRole('button', { name: 'Guardar' }).click()
    await expect(editor).toHaveCount(0)

    await page.getByRole('searchbox', { name: 'Buscar por nombre, teléfono o código' }).fill('7777')
    await expect(page.getByText('Paciente Prueba E2E').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('Paciente Demo Uno')).toHaveCount(0)

    await page.goto('/pacientes/qa-pt1')
    await expect(page.getByRole('heading', { name: 'Paciente Demo Uno' })).toBeVisible()
    await expect(page.getByText('Observación administrativa ficticia.')).toBeVisible()
    await expect(page.getByRole('link', { name: /Agendar cita/ }).first()).toBeVisible()
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page)
    expect(errors).toEqual([])
  })
})

test.describe('Agenda', () => {
  test('agenda una cita con disponibilidad real e impide el solapamiento', async ({ page }) => {
    const errors = trackConsole(page)
    await login(page)
    const monday = clinicDay(8, 1)
    let dialog = await newAppointment(page, monday, '10:00', 'Paciente Demo Dos')
    await expect(dialog.getByTestId('disponible')).toBeVisible()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Agendar', exact: true }).click()
    await expect(page.getByText('Cita agendada').first()).toBeVisible()
    // Se abre el detalle de la cita recién creada.
    const detail = page.getByRole('dialog', { name: 'Paciente Demo Dos' })
    await expect(detail).toBeVisible()
    await detail.getByRole('button', { name: 'Confirmar' }).click()
    await expect(detail.getByText('Confirmada').first()).toBeVisible()
    await page.keyboard.press('Escape')

    // Mismo técnico y hora: bloqueado.
    dialog = await newAppointment(page, monday, '10:15', 'Paciente Demo Cinco')
    await expect(dialog.getByText(/ya tiene una cita/i).first()).toBeVisible()
    await dialog.getByRole('button', { name: 'Agendar', exact: true }).click()
    await expect(page.getByText('Cita agendada')).toHaveCount(0)
    await expect(dialog).toBeVisible()

    // Descanso (12:00–13:00): aviso que requiere confirmar el sobreturno.
    await dialog.getByRole('textbox', { name: 'Hora' }).fill('12:15')
    await expect(dialog.getByText(/descanso/i).first()).toBeVisible()
    await dialog.getByRole('checkbox', { name: /sobreturno/ }).check()
    await dialog.getByRole('button', { name: 'Agendar', exact: true }).click()
    await expect(page.getByText('Cita agendada').first()).toBeVisible()
    expect(errors).toEqual([])
  })

  test('inicia, finaliza y cancela citas de hoy conservando el historial', async ({ page }) => {
    await login(page)
    await page.goto(`/agenda?cita=qa-c4`)
    const detail = page.getByRole('dialog', { name: 'Paciente Demo Uno' })
    await detail.getByRole('button', { name: 'Iniciar atención' }).click()
    await expect(detail.getByText('En atención').first()).toBeVisible()
    await detail.getByRole('button', { name: 'Finalizar' }).click()
    await expect(detail.getByText('Finalizada').first()).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Reprogramar' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await page.goto(`/agenda?cita=qa-c6`)
    const other = page.getByRole('dialog', { name: 'Paciente Demo Cinco' })
    await other.getByRole('button', { name: 'Cancelar cita' }).click()
    const confirm = other.getByRole('button', { name: 'Cancelar cita' })
    await expect(confirm).toBeDisabled()
    await other.getByLabel('Motivo de la cancelación').fill('Paciente solicitó otra fecha (ficticio)')
    await confirm.click()
    await expect(other.getByText('Cancelada').first()).toBeVisible()
    await expect(other.getByText('Paciente solicitó otra fecha (ficticio)').first()).toBeVisible()
    await expectAccessible(page)
  })

  test('vistas día, semana y mes sin desbordes ni errores de accesibilidad', async ({ page }, info) => {
    await login(page)
    await page.goto('/agenda')
    // Teléfono: lista cronológica; tablet y computadora: columnas por técnico.
    await expect(page.getByTestId(isPhone(info) ? 'agenda-lista' : 'agenda-day')).toBeVisible()
    await expect(page.getByTestId('cita').first()).toBeVisible()
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page)
    for (const view of ['Semana', 'Mes'] as const) {
      await page.getByRole('radio', { name: view }).click()
      await expect(page.getByTestId(view === 'Semana' ? 'agenda-week' : 'agenda-month')).toBeVisible()
      await expectAccessible(page)
      if (!isPhone(info)) await expectNoHorizontalOverflow(page)
    }
  })

  test('recordatorios: prepara el mensaje de WhatsApp y marca enviado', async ({ page }) => {
    await login(page)
    await page.goto('/agenda')
    const panel = page.getByTestId('recordatorios')
    await panel.scrollIntoViewIfNeeded()
    const sent = panel.getByRole('button', { name: /^Marcar enviado:/ }).first()
    await expect(sent).toBeVisible()
    const before = await panel.getByRole('button', { name: /^Marcar enviado:/ }).count()
    await sent.click()
    await expect(panel.getByRole('button', { name: /^Marcar enviado:/ })).toHaveCount(before - 1)

    await page.goto(`/agenda?fecha=${clinicDay(1)}&cita=qa-c7`)
    const detail = page.getByRole('dialog', { name: 'Paciente Demo Tres' })
    await expect(detail).toBeVisible()
    const wa = page.getByRole('link', { name: /WhatsApp/ }).first()
    if (await wa.count()) await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/505\d+\?text=/)
  })
})

test.describe('Personal, comisiones y cuenta', () => {
  test('gestiona la jornada y una ausencia de un técnico', async ({ page }) => {
    await login(page)
    await page.goto('/personal')
    await page.getByRole('button', { name: 'Horario y ausencias de Técnico Demo A' }).filter({ visible: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Horario de Técnico Demo A' })
    await expect(dialog.getByText('Lunes').first()).toBeVisible()
    const day = clinicDay(20)
    await dialog.getByLabel('Desde', { exact: true }).fill(day)
    await dialog.getByLabel('Hasta', { exact: true }).fill(day)
    await dialog.getByLabel('Nota').fill('Capacitación ficticia')
    await dialog.getByRole('button', { name: /Registrar ausencia|Registrar de todas formas/ }).click()
    await expect(dialog.getByText('Capacitación ficticia')).toBeVisible()
    await expectAccessible(page)
  })

  test('registra una nueva vigencia de comisión sin alterar la anterior', async ({ page }) => {
    await login(page)
    await page.goto('/configuracion/comisiones')
    const action = page
      .getByRole('button', { name: /^Nueva vigencia de / })
      .filter({ visible: true })
      .first()
    await action.click()
    const dialog = page.getByRole('dialog', { name: /^Nueva vigencia/ })
    await dialog.getByLabel('Nuevo porcentaje (%)').fill('15')
    await dialog.getByLabel('Vigente desde').fill('2020-01-01')
    await dialog.getByRole('button', { name: 'Registrar vigencia' }).click()
    await expect(dialog.getByText(/Debe comenzar/)).toBeVisible()
    await dialog.getByLabel('Vigente desde').fill(clinicDay(30))
    await dialog.getByRole('button', { name: 'Registrar vigencia' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('Programada').filter({ visible: true }).first()).toBeVisible()
  })

  test('recuperación de contraseña y sesiones', async ({ page }) => {
    await page.goto('/ingresar?qa=demo')
    await page.getByRole('link', { name: '¿Olvidó su contraseña?' }).click()
    await expect(page.getByRole('heading', { name: 'Recuperar contraseña' })).toBeVisible()
    await page.getByLabel('Correo electrónico').fill('admin@qa.podolife.test')
    await page.getByRole('button', { name: 'Enviar enlace' }).click()
    await expect(page.getByText('Solicitud registrada')).toBeVisible()
    await expectAccessible(page)

    await page.goto('/restablecer?qa-recuperacion=1')
    await expect(page.getByLabel('Nueva contraseña')).toBeVisible()
    await page.getByLabel('Nueva contraseña').fill('corta')
    await page.getByRole('button', { name: 'Guardar contraseña' }).click()
    await expect(page.getByText('Use al menos 10 caracteres.')).toBeVisible()
    await page.getByLabel('Nueva contraseña').fill('ClinicaQa2026')
    await page.getByLabel('Confirmar contraseña').fill('ClinicaQa2026')
    await page.getByRole('button', { name: 'Guardar contraseña' }).click()
    await expect(page.getByText('Contraseña actualizada').first()).toBeVisible()

    await page.goto('/configuracion/cuenta')
    await page.getByRole('button', { name: 'Cerrar sesión en otros dispositivos' }).click()
    await expect(page.getByText('Sesiones cerradas').first()).toBeVisible()
    await expectAccessible(page)
  })
})

test.describe('Auditoría PR #3', () => {
  test('hallazgo 2: recargar tras 30 minutos sin actividad cierra la sesión de este equipo', async ({ page }) => {
    await login(page)
    await page.goto('/agenda')
    await expect(page.getByRole('heading', { name: 'Agenda', level: 1 })).toBeVisible()
    // Última actividad registrada hace 31 minutos: montar la aplicación no cuenta como actividad.
    await page.evaluate(() => localStorage.setItem('podolife-last-activity', String(Date.now() - 31 * 60_000)))
    await page.reload()
    await expect(page).toHaveURL(/\/ingresar/)
    await expect(page.getByText(/inactividad/i).first()).toBeVisible()
  })

  test('hallazgo 8: un enlace de recuperación abierto en otra ruta lleva a definir la contraseña', async ({ page }) => {
    await page.goto('/agenda?qa=demo&qa-recuperacion=1')
    await expect(page).toHaveURL(/\/restablecer/)
    await expect(page.getByLabel('Nueva contraseña')).toBeVisible()
  })
})
