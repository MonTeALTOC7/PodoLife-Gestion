import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, isPhone, login, trackConsole } from './helpers'

const RECEPCION = 'recepcion@qa.podolife.test'
const TECNICO = 'tecnico@qa.podolife.test'

const NO_DISPONIBLE = 'Esta pantalla no está disponible para su perfil'

async function visit(page: Page, path: string) {
  await page.goto(path)
}

test('recepción: opera agenda, ventas y caja, pero no salarios, finanzas ni configuración sensible', async ({
  page,
}, info) => {
  const errors = trackConsole(page)
  await login(page, 'demo', RECEPCION)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Acceso directo por URL a pantallas protegidas.
  for (const path of ['/planilla', '/personal', '/reportes', '/gastos', '/compras']) {
    await visit(page, path)
    await expect(page.getByText(NO_DISPONIBLE)).toBeVisible()
  }
  await visit(page, '/configuracion/usuarios')
  await expect(page.getByRole('heading', { name: 'Usuarios y perfiles' })).toHaveCount(0)
  await visit(page, '/configuracion/clinica')
  await expect(page).toHaveURL(/\/configuracion\/cuenta/)
  // Pantallas permitidas.
  for (const path of ['/agenda', '/pacientes', '/ventas', '/caja', '/inventario']) {
    await visit(page, path)
    await expect(page.getByText(NO_DISPONIBLE)).toHaveCount(0)
  }
  // El Inicio no muestra finanzas.
  await visit(page, '/')
  await expect(page.getByText('Resumen del período')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  if (!isPhone(info)) {
    await expect(page.getByRole('link', { name: 'Personal' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Reportes' })).toHaveCount(0)
  }
  expect(errors).toEqual([])
})

test('técnico: ve agenda y pacientes, escribe notas clínicas, pero no caja, ventas ni finanzas', async ({ page }) => {
  await login(page, 'demo', TECNICO)
  for (const path of ['/caja', '/ventas', '/gastos', '/planilla', '/inventario']) {
    await visit(page, path)
    await expect(page.getByText(NO_DISPONIBLE)).toBeVisible()
  }
  await visit(page, '/pacientes/qa-pt1')
  await expect(page.getByRole('region', { name: 'Notas clínicas' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Agendar cita' })).toHaveCount(0)
  // Sin permiso de escritura no se ofrecen altas; la lista trae solo sus pacientes asignados.
  await visit(page, '/pacientes')
  await expect(page.getByRole('button', { name: 'Registrar paciente' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Editar / })).toHaveCount(0)
  await expect(page.getByText('Paciente Demo Dos')).toHaveCount(0)
  await visit(page, '/agenda')
  await expect(page.getByRole('button', { name: /Nueva cita/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Recordatorios' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Historial de ventas' })).toHaveCount(0)
})

test('usuario sin perfil no entra; el administrador gestiona perfiles y ve la matriz', async ({ page }) => {
  await page.goto('/?qa=demo')
  await page.getByLabel('Correo electrónico').fill('sinacceso@qa.podolife.test')
  await page.getByLabel(/^Contraseña/).fill('qa-podolife')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Acceso no autorizado' })).toBeVisible()

  await page.evaluate(() => sessionStorage.clear())
  await login(page)
  await page.goto('/configuracion/usuarios')
  await expect(page.getByRole('heading', { name: 'Usuarios y perfiles' })).toBeVisible()
  await expect(page.getByText('Cuenta administradora').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole('table', { name: 'Permisos por perfil' })).toBeVisible()
  // Cuenta existente: solo se le asigna perfil.
  await page.getByRole('button', { name: 'Nuevo usuario' }).click()
  const d = page.getByRole('dialog', { name: 'Nuevo usuario' })
  await d.getByLabel('Cuenta existente (solo asignar perfil)').check()
  await d.getByLabel('Correo de la cuenta').fill('nadie@qa.podolife.test')
  await d.getByLabel('Nombre visible').fill('Nadie')
  await d.getByRole('button', { name: 'Guardar' }).click()
  await expect(d.getByRole('alert')).toContainText('No existe una cuenta')
  await d.getByRole('button', { name: 'Cancelar' }).click()

  // Alta de un técnico: exige la ficha de personal y la contraseña temporal.
  await page.getByRole('button', { name: 'Nuevo usuario' }).click()
  await d.getByLabel('Correo de la cuenta').fill('auxiliar@qa.podolife.test')
  await d.getByLabel('Nombre visible').fill('Auxiliar Nuevo')
  await d.getByLabel('Perfil', { exact: true }).selectOption({ label: 'Técnico' })
  await d.getByLabel('Contraseña temporal').fill('Temporal-12345')
  await d.getByRole('button', { name: 'Crear usuario' }).click()
  await expect(d.getByRole('alert')).toContainText('ficha de personal')
  await d.getByLabel('Ficha de personal').selectOption({ label: 'Técnico Demo B' })
  await expectAccessible(page)
  await d.getByRole('button', { name: 'Crear usuario' }).click()
  await expect(d).toBeHidden()
  await expect(page.getByText('Auxiliar Nuevo').filter({ visible: true }).first()).toBeVisible()
  await expectNoHorizontalOverflow(page)

  await expectNoHorizontalOverflow(page)
})

test('permisos individuales: se agregan y quitan por persona, y la pantalla de esa persona cambia', async ({
  page,
}, info) => {
  const errors = trackConsole(page)
  await login(page)
  await page.goto('/configuracion/usuarios')
  const rowButton = () =>
    isPhone(info)
      ? page.getByRole('button', { name: 'Permisos', exact: true }).filter({ visible: true }).first()
      : page.getByRole('row', { name: /Recepción QA/ }).getByRole('button', { name: 'Permisos', exact: true })
  await rowButton().click()
  const d = page.getByRole('dialog', { name: 'Permisos de Recepción QA' })
  await expect(d.getByText('Igual a la plantilla del perfil.')).toBeVisible()
  await expect(d.getByLabel('Ver todas las citas y pacientes (no solo los propios)')).toBeDisabled()
  await expect(d.getByText('Administrar usuarios y perfiles')).toHaveCount(0)
  // Agregar gastos activa también la consulta; quitar la operación de caja no arrastra el cobro.
  await d.getByRole('checkbox', { name: /Registrar y anular compras y gastos/ }).check()
  await expect(d.getByRole('status')).toContainText('También se activó')
  await expect(d.getByRole('checkbox', { name: /Consulta financiera/ })).toBeChecked()
  await d.getByRole('checkbox', { name: /Abrir, mover, contar y cerrar caja/ }).uncheck()
  await expect(d.getByRole('checkbox', { name: /^Cobrar/ })).toBeChecked()
  await expectAccessible(page)
  await expectNoHorizontalOverflow(page)
  await d.getByRole('button', { name: 'Guardar permisos' }).click()
  await expect(d).toBeHidden()
  await expect(page.getByText('Personalizado').filter({ visible: true })).toHaveCount(1)

  // Entra la otra persona, sin reiniciar los datos ficticios.
  await page.evaluate(() => sessionStorage.removeItem('podolife-qa-session'))
  await page.goto('/')
  await page.getByLabel('Correo electrónico').fill(RECEPCION)
  await page.getByLabel(/^Contraseña/).fill('qa-podolife')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toHaveCount(0)
  await visit(page, '/gastos')
  await expect(page.getByRole('button', { name: 'Registrar gasto' })).toBeVisible()
  await visit(page, '/caja')
  await expect(page.getByRole('button', { name: /Abrir caja/ })).toHaveCount(0)
  await visit(page, '/planilla')
  await expect(page.getByText(NO_DISPONIBLE)).toBeVisible()
  // Inventario: consulta existencias, sin acciones que la base rechazaría.
  await visit(page, '/inventario')
  await expect(page.getByRole('button', { name: 'Ajuste' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Editar / })).toHaveCount(0)
  await expect(page.getByText(/Existencias de (productos|insumos)/)).toHaveCount(1)
  expect(errors).toEqual([])
})
