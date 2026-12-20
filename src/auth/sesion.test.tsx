import { act, render, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewayProvider } from '@/data/GatewayContext'
import { createQaGateway, QA_CREDENTIALS } from '@/data/qa-gateway'
import { AppError } from '@/data/errors'
import { ACTIVITY_KEY, readActivity } from './activity'
import { AuthProvider, useAuth } from './AuthContext'
import { IDLE_MINUTES, useIdleSignOut } from './useIdleSignOut'

// Hallazgo 2 de la auditoría: cierre de sesión local e inactividad por dispositivo.
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})
// Deja terminar las operaciones asíncronas simuladas (retardos del modo QA) antes de la siguiente prueba.
afterEach(async () => {
  vi.useRealTimers()
  await new Promise((r) => setTimeout(r, 500))
})

function setup(signOut?: () => Promise<void>) {
  const gateway = createQaGateway()
  if (signOut) gateway.auth.signOut = signOut
  const queryClient = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <GatewayProvider gateway={gateway}>
        <AuthProvider>{children}</AuthProvider>
      </GatewayProvider>
    </QueryClientProvider>
  )
  return { gateway, queryClient, wrapper }
}

describe('cierre de sesión', () => {
  it('si la red falla al revocar, este equipo queda igualmente sin sesión ni datos en memoria', async () => {
    const { wrapper, queryClient } = setup(() =>
      Promise.reject(new AppError('network', 'Sin conexión con el servidor.')),
    )
    const { result } = renderHook(() => useAuth(), { wrapper })
    await waitFor(() => expect(result.current.status).not.toBe('loading'))
    await act(() => result.current.signIn(QA_CREDENTIALS.email, QA_CREDENTIALS.password))
    expect(result.current.status).toBe('authorized')
    // Espera a que se asiente la notificación de inicio de sesión del gateway.
    await act(() => new Promise((r) => setTimeout(r, 300)))
    queryClient.setQueryData(['pacientes'], [{ id: 'x' }])
    await act(() => result.current.signOut())
    expect(result.current.status).toBe('signed-out')
    expect(queryClient.getQueryData(['pacientes'])).toBeUndefined()
    expect(localStorage.getItem(ACTIVITY_KEY)).toBeNull()
  })

  it('iniciar sesión registra la actividad de este equipo', async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useAuth(), { wrapper })
    await waitFor(() => expect(result.current.status).not.toBe('loading'))
    const before = Date.now()
    await act(() => result.current.signIn(QA_CREDENTIALS.email, QA_CREDENTIALS.password))
    expect(readActivity()).toBeGreaterThanOrEqual(before)
  })
})

describe('inactividad', () => {
  function Probe() {
    useIdleSignOut()
    const { status } = useAuth()
    return <p data-testid="estado">{status}</p>
  }
  function Login() {
    const location = useLocation()
    return <p data-testid="login">{String((location.state as { reason?: string } | null)?.reason)}</p>
  }
  async function mount() {
    const { wrapper, gateway } = setup()
    await gateway.auth.signIn(QA_CREDENTIALS.email, QA_CREDENTIALS.password)
    const view = render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<Probe />} />
          <Route path="/ingresar" element={<Login />} />
        </Routes>
      </MemoryRouter>,
      { wrapper },
    )
    return view
  }

  it('recargar tras más de 30 minutos sin actividad cierra la sesión (el montaje no cuenta como actividad)', async () => {
    localStorage.setItem(ACTIVITY_KEY, String(Date.now() - (IDLE_MINUTES + 1) * 60_000))
    const view = await mount()
    expect(await view.findByTestId('login')).toHaveTextContent('inactividad')
  })

  it('con actividad reciente, montar de nuevo no reinicia ni cierra', async () => {
    const recent = Date.now() - 5 * 60_000
    localStorage.setItem(ACTIVITY_KEY, String(recent))
    const view = await mount()
    await waitFor(() => expect(view.getByTestId('estado')).toHaveTextContent('authorized'))
    expect(readActivity()).toBe(recent)
    view.unmount()
    await mount()
    expect(readActivity()).toBe(recent)
  })
})
