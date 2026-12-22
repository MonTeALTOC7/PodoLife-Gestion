import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createQaGateway, QA_CREDENTIALS, QA_NO_ACCESS_EMAIL } from '@/data/qa-gateway'
import { ConfigMissingScreen } from '@/features/auth/StatusScreens'
import { App } from './App'

// El registro del service worker no aplica en jsdom.
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: async () => {} }),
}))

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

async function login(email: string = QA_CREDENTIALS.email) {
  const user = userEvent.setup()
  render(<App gateway={createQaGateway()} />)
  await screen.findByRole('heading', { name: 'Ingresar' })
  await user.type(screen.getByLabelText(/Correo electrónico/), email)
  await user.type(screen.getByLabelText(/^Contraseña/), QA_CREDENTIALS.password)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  return user
}

describe('App', () => {
  it('redirige al ingreso y valida campos', async () => {
    const user = userEvent.setup()
    render(<App gateway={createQaGateway()} />)
    await screen.findByRole('heading', { name: 'Ingresar' })
    await user.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(screen.getByText('Ingrese un correo válido.')).toBeInTheDocument()
    expect(screen.getByText('Ingrese su contraseña.')).toBeInTheDocument()
  })

  it('ingresa y muestra el inicio operativo con datos reales', async () => {
    const user = await login()
    expect(await screen.findByRole('heading', { name: 'Citas de hoy' })).toBeInTheDocument()
    // Accesos inmediatos del día.
    const main = screen.getByRole('navigation', { name: 'Acciones principales' })
    expect(
      within(main)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Nueva cita', 'Cobrar', 'Registrar gasto'])
    // Demo: tres citas activas hoy, sin ventas, caja cerrada y nada por reponer.
    await waitFor(() => expect(within(screen.getByTestId('citas-hoy')).getAllByRole('link')).toHaveLength(3))
    await waitFor(() => expect(screen.getByTestId('ventas-hoy')).toHaveTextContent(/C\$0\.00.*0 ventas/))
    await waitFor(() => expect(screen.getByTestId('estado-caja')).toHaveTextContent('Cerrada'))
    await waitFor(() => expect(screen.getByTestId('por-reponer')).toHaveTextContent('Todo está sobre el mínimo'))
    await waitFor(() => expect(screen.getByTestId('setup-progress')).toHaveTextContent('9/10'))
    // El resumen por período queda a la vista solo cuando se pide.
    expect(screen.queryByTestId('indicador-gastos')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Resumen de la semana y el mes' }))
    expect(await within(screen.getByTestId('indicador-gastos')).findByText('C$0.00')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('indicador-ventas')).toHaveTextContent(/0 venta\(s\)/))
    await waitFor(() => expect(screen.getByTestId('indicador-stock')).toHaveTextContent(/Stock bajo.*0/))
  })

  it('agrupa el menú en seis secciones con Configuración aparte', async () => {
    await login()
    await screen.findByRole('heading', { name: 'Citas de hoy' })
    const menu = screen.getByRole('navigation', { name: 'Menú principal' })
    expect(
      within(menu)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Inicio', 'Agenda', 'Caja y ventas', 'Inventario', 'Personal', 'Reportes'])
    expect(within(menu).getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    const bottom = screen.getByRole('navigation', { name: 'Navegación principal' })
    expect(
      within(bottom)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Inicio', 'Agenda', 'Cobrar', 'Pacientes'])
    expect(within(bottom).getByRole('button', { name: 'Más' })).toBeInTheDocument()
  })

  it('muestra las pestañas de la sección y permite volver', async () => {
    const user = await login()
    await screen.findByRole('heading', { name: 'Citas de hoy' })
    expect(screen.queryByRole('button', { name: 'Volver' })).toBeNull()
    const menu = screen.getByRole('navigation', { name: 'Menú principal' })
    await user.click(within(menu).getByRole('link', { name: 'Caja y ventas' }))
    const tabs = await screen.findByRole('navigation', { name: 'Pantallas de Caja y ventas' })
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Ventas', 'Caja', 'Gastos'])
    await user.click(within(tabs).getByRole('link', { name: 'Caja' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Caja' })).toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Caja y ventas' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('button', { name: 'Volver' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ventas' })).toBeInTheDocument()
  })

  it('bloquea cuentas autenticadas sin autorización', async () => {
    await login(QA_NO_ACCESS_EMAIL)
    expect(await screen.findByRole('heading', { name: 'Acceso no autorizado' })).toBeInTheDocument()
  })

  it('usa el logo oficial de public/brand/ si existe; si no, el nombre en texto', async () => {
    render(<App gateway={createQaGateway()} />)
    if (__BRAND_LOGO_FILE__) {
      const logos = await screen.findAllByTestId('brand-logo')
      expect(logos[0]).toHaveAttribute('src', expect.stringContaining(__BRAND_LOGO_FILE__))
      expect(logos[0]).toHaveAccessibleName('Podo Life Clínica Podológica')
      expect(screen.queryByTestId('brand-wordmark')).toBeNull()
    } else {
      expect((await screen.findAllByTestId('brand-wordmark')).length).toBeGreaterThan(0)
      expect(screen.queryByTestId('brand-logo')).toBeNull()
    }
  })
})

describe('ConfigMissingScreen', () => {
  it('lista los problemas de configuración sin mostrar datos', () => {
    render(<ConfigMissingScreen issues={['Falta VITE_SUPABASE_URL.']} />)
    expect(screen.getByRole('heading', { name: 'Aplicación no disponible' })).toBeInTheDocument()
    expect(screen.getByText('Falta VITE_SUPABASE_URL.')).toBeInTheDocument()
  })
})
