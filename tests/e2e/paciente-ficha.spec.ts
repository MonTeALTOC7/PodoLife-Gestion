import { expect, test } from '@playwright/test'
import { expectNoHorizontalOverflow, login, trackConsole } from './helpers'

test('ficha integral: datos, citas, cobros, notas clínicas de solo adición y seguimiento', async ({ page }) => {
  const errors = trackConsole(page)
  await login(page)
  await page.goto('/pacientes/qa-pt1')
  await expect(page.getByRole('heading', { name: 'Paciente Demo Uno', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Atenciones y citas' })).toBeVisible()
  await expect(page.getByLabel('Pagos y saldo')).toBeVisible()

  const notes = page.getByRole('region', { name: 'Notas clínicas' })
  await notes.getByRole('button', { name: 'Agregar nota' }).click()
  await notes.getByLabel('Tipo').selectOption('recomendacion')
  await notes.getByLabel('Nota').fill('Usar calzado cerrado y secar bien entre los dedos')
  await notes.getByRole('button', { name: 'Guardar nota' }).click()
  await expect(notes.getByText('Usar calzado cerrado y secar bien entre los dedos')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recomendaciones y seguimiento' })).toContainText('calzado cerrado')

  // No hay edición: la corrección es una nota nueva.
  await expect(notes.getByRole('button', { name: /Editar/ })).toHaveCount(0)
  await notes.getByRole('button', { name: 'Corregir con una nota nueva' }).click()
  await notes.getByLabel('Nota').fill('Corrección: secar también el talón')
  await notes.getByRole('button', { name: 'Guardar nota' }).click()
  await expect(notes.getByText('Corrige una nota anterior')).toBeVisible()
  await expect(notes.getByText('Usar calzado cerrado y secar bien entre los dedos')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
