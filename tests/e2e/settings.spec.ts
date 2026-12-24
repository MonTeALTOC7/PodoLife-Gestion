import { expect, test, type Page } from '@playwright/test'
import { login } from './helpers'

async function openSection(page: Page, slug: string) {
  await page.goto(`/configuracion/${slug}`)
}

test.describe('Configuración', () => {
  test('edita los datos de la clínica con validación y confirmación', async ({ page }) => {
    await login(page)
    await openSection(page, 'clinica')
    const name = page.getByLabel(/^Nombre comercial/)
    await expect(name).toHaveValue('Clínica Demo QA')
    await name.fill('')
    await page.getByLabel('Correo electrónico').fill('no-es-correo')
    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByText('El nombre comercial es obligatorio.')).toBeVisible()
    await expect(page.getByText('Correo electrónico no válido.')).toBeVisible()
    await name.fill('Clínica Demo QA editada')
    await page.getByLabel('Correo electrónico').fill('qa@ejemplo.test')
    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByText('Datos de la clínica guardados')).toBeVisible()
    await page.goto('/')
    await expect(page.getByText('Clínica Demo QA editada')).toBeVisible()
  })

  test('alta, validación, duplicado, edición, desactivación y baja de medios de pago', async ({ page }) => {
    await login(page)
    await openSection(page, 'medios-de-pago')
    const section = page.getByRole('region', { name: 'Medios de pago' })

    await section.getByRole('button', { name: 'Agregar' }).click()
    const dialog = page.getByRole('dialog', { name: 'Agregar medio de pago' })
    await dialog.getByLabel(/^Nombre/).fill('Transferencia QA')
    await dialog.getByLabel(/^Código/).fill('con espacio')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog.getByText(/2 a 20 caracteres/)).toBeVisible()

    // Código duplicado: el error de la fuente de datos se muestra sin cerrar el formulario.
    await dialog.getByLabel(/^Código/).fill('QA-EFECTIVO')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Ya existe un registro con ese código o nombre.')).toBeVisible()
    await expect(dialog).toBeVisible()

    await dialog.getByLabel(/^Código/).fill('qa-transf')
    await dialog.getByLabel('Tipo').selectOption('transferencia')
    await dialog.getByRole('switch', { name: 'Exigir referencia' }).click()
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('Medio de pago creado')).toBeVisible()
    await expect(section.getByText('QA-TRANSF').filter({ visible: true }).first()).toBeVisible()

    await section.getByRole('button', { name: 'Editar Transferencia QA' }).first().click()
    const edit = page.getByRole('dialog', { name: 'Editar medio de pago' })
    await edit.getByLabel(/^Nombre/).fill('Transferencia bancaria QA')
    await edit.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Medio de pago actualizado')).toBeVisible()

    await section.getByRole('button', { name: 'Desactivar Transferencia bancaria QA' }).first().click()
    await expect(section.getByRole('button', { name: 'Activar Transferencia bancaria QA' }).first()).toBeVisible()

    await section.getByRole('button', { name: 'Eliminar Transferencia bancaria QA' }).first().click()
    await page.getByRole('dialog', { name: 'Eliminar medio de pago' }).getByRole('button', { name: 'Eliminar' }).click()
    await expect(page.getByText('Medio de pago eliminado')).toBeVisible()
    await expect(section.getByText('Transferencia bancaria QA')).toHaveCount(0)
  })

  test('no elimina una sucursal con almacenes y sugiere desactivarla', async ({ page }) => {
    await login(page, 'multi')
    await openSection(page, 'sucursales')
    const section = page.getByRole('region', { name: 'Sucursales' })
    await section.getByRole('button', { name: 'Eliminar Sucursal Demo QA' }).first().click()
    await page.getByRole('dialog', { name: 'Eliminar sucursal' }).getByRole('button', { name: 'Eliminar' }).click()
    await expect(page.getByText(/relacionado con otros datos/)).toBeVisible()
    await expect(section.getByText('Sucursal Demo QA').filter({ visible: true }).first()).toBeVisible()
  })

  test('crea un almacén asociado a una sucursal', async ({ page }) => {
    await login(page, 'multi')
    await openSection(page, 'almacenes')
    const section = page.getByRole('region', { name: 'Almacenes' })
    await section.getByRole('button', { name: 'Agregar' }).click()
    const dialog = page.getByRole('dialog', { name: 'Agregar almacén' })
    await dialog.getByLabel(/^Nombre/).fill('Bodega general QA')
    await dialog.getByLabel(/^Código/).fill('QA-GENERAL')
    await expect(dialog.getByLabel(/^Sucursal/)).toHaveValue(/.+/)
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Almacén creado')).toBeVisible()
    await expect(section.getByText('Bodega general QA').filter({ visible: true }).first()).toBeVisible()
  })
})
