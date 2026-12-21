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

  it('ingresa y muestra el inicio con estado de configuración real', async () => {
    await login()
    expect(await screen.findByRole('heading', { name: 'Indicadores' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('setup-progress')).toHaveTextContent('9/10'))
    // Los gastos se calculan con los registros reales (en QA, ninguno).
    expect(await within(screen.getByTestId('indicador-gastos')).findByText('C$0.00')).toBeInTheDocument()
    // Ventas, comisiones y stock (fase 3) se calculan con operaciones reales: sin ventas, C$ 0.
    await waitFor(() => expect(screen.getByTestId('indicador-ventas')).toHaveTextContent(/0 venta\(s\)/))
    await waitFor(() => expect(screen.getByTestId('indicador-stock')).toHaveTextContent(/Stock bajo.*0/))
    // La agenda (fase 2) se calcula con las citas registradas (demo: 3 citas activas hoy).
    await waitFor(() => expect(screen.getByTestId('indicador-citas')).toHaveTextContent(/Citas agendadas.*3/))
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
