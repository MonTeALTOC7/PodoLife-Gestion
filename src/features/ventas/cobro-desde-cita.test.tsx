import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { AppError } from '@/data/errors'
import { createQaGateway, QA_CREDENTIALS } from '@/data/qa-gateway'
import { addDays, clinicDateKey, formatDateKey } from '@/lib/format'

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: async () => {} }),
}))

/** Pasarela de demostración en la que se puede hacer fallar la lectura de citas o de ventas. */
function failingGateway() {
  const g = createQaGateway()
  const fail = { appointments: false, sales: false, pending: false }
  const appointments = g.agenda.appointments.bind(g.agenda)
  const sales = g.commerce.sales.bind(g.commerce)
  const saleOf = g.commerce.appointmentSaleId.bind(g.commerce)
  const pending = g.agenda.pendingCharges.bind(g.agenda)
  // `invalid` no se reintenta automáticamente: el error aparece de inmediato.
  g.agenda.appointments = (range) =>
    fail.appointments ? Promise.reject(new AppError('invalid', 'Error de prueba.')) : appointments(range)
  g.commerce.sales = (query) =>
    fail.sales ? Promise.reject(new AppError('invalid', 'Error de prueba.')) : sales(query)
  g.commerce.appointmentSaleId = (id) =>
    fail.sales ? Promise.reject(new AppError('invalid', 'Error de prueba.')) : saleOf(id)
  g.agenda.pendingCharges = (query) =>
    fail.pending ? Promise.reject(new AppError('invalid', 'Error de prueba.')) : pending(query)
  return { g, fail }
}

async function start(path: string, gateway = createQaGateway()) {
  window.history.replaceState(null, '', path)
  const user = userEvent.setup()
  render(<App gateway={gateway} />)
  await screen.findByRole('heading', { name: 'Ingresar' })
  await user.type(screen.getByLabelText(/Correo electrónico/), QA_CREDENTIALS.email)
  await user.type(screen.getByLabelText(/^Contraseña/), QA_CREDENTIALS.password)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  return user
}

const search = () => new URLSearchParams(window.location.search)

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

describe('Ventas: cobro desde la cita', () => {
  it('carga la cita y solo entonces quita el parámetro de la dirección', async () => {
    await start('/ventas?qa=demo&cita=qa-c4')
    expect(await screen.findByText('Cobro de la cita de hoy')).toBeInTheDocument()
    await waitFor(() => expect(search().get('cita')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('si falla la consulta no marca la cita como cargada, avisa y permite reintentar', async () => {
    const { g, fail } = failingGateway()
    fail.sales = true
    const user = await start('/ventas?qa=demo&cita=qa-c4', g)
    const alert = await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(alert).toHaveTextContent('No se pudo cargar la cita para cobrarla')
    expect(search().get('cita')).toBe('qa-c4')
    expect(screen.queryByText('Cobro de la cita de hoy')).toBeNull()

    fail.sales = false
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Cobro de la cita de hoy')).toBeInTheDocument()
    await waitFor(() => expect(search().get('cita')).toBeNull())
  })

  it('una cita inexistente no se carga: se explica y se puede seguir sin ella', async () => {
    const user = await start('/ventas?qa=demo&cita=no-existe')
    const notice = await screen.findByText('No encontramos esa cita')
    expect(search().get('cita')).toBe('no-existe')
    expect(screen.queryByText('Cobro de la cita de hoy')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Cobrar sin la cita' }))
    await waitFor(() => expect(notice).not.toBeInTheDocument())
    expect(search().get('cita')).toBeNull()
  })
})

describe('Ventas: cobro posterior de una atención de un día anterior', () => {
  const yesterday = formatDateKey(addDays(clinicDateKey(), -1), { day: 'numeric', month: 'short' })

  it('carga la atención finalizada de ayer sin cobrar, con su fecha', async () => {
    await start('/ventas?qa=demo&cita=qa-c1')
    expect(await screen.findByText(`Cobro de la atención del ${yesterday}`)).toBeInTheDocument()
    await waitFor(() => expect(search().get('cita')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('no carga una inasistencia de ayer ni una cita de mañana', async () => {
    await start('/ventas?qa=demo&cita=qa-c2')
    expect(await screen.findByText(/no se puede cobrar$/)).toBeInTheDocument()
    expect(screen.queryByText(/^Cobro de la/)).toBeNull()
  })

  it('una cita futura se explica: se cobra el día de la atención', async () => {
    await start('/ventas?qa=demo&cita=qa-c7')
    expect(await screen.findByText(/no se puede cobrar en esta fecha/)).toBeInTheDocument()
    expect(search().get('cita')).toBe('qa-c7')
  })

  it('una atención ya cobrada no se vuelve a cargar', async () => {
    const g = createQaGateway()
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })
    await g.commerce.confirmSale({
      requestId: crypto.randomUUID(),
      branchId: 'qa-b1',
      warehouseId: null,
      patientId: null,
      appointmentId: 'qa-c1',
      customerName: null,
      notes: null,
      discountReason: null,
      lines: [{ kind: 'servicio', serviceId: 'qa-sv1', staffId: 'qa-s1', quantity: 1, unitPrice: 100, discount: 0 }],
      payments: [{ paymentMethodId: 'qa-p1', amount: 100, tendered: 100 }],
    })
    await start('/ventas?qa=demo&cita=qa-c1', g)
    expect(await screen.findByText(/ya fue cobrada/)).toBeInTheDocument()
    expect(screen.queryByText(/^Cobro de la/)).toBeNull()
  })
})

describe('Inicio: cobros pendientes', () => {
  it('muestra los pendientes de días anteriores con su fecha y atraso', async () => {
    await start('/?qa=demo')
    const list = await screen.findByTestId('cobros-atrasados')
    expect(screen.getByRole('heading', { name: /De días anteriores/ })).toHaveTextContent('1')
    expect(list).toHaveTextContent('Paciente Demo Uno')
    expect(list).toHaveTextContent('Ayer')
    expect(within(list).getByRole('link', { name: /Cobrar a Paciente Demo Uno/ })).toHaveAttribute(
      'href',
      '/ventas?cita=qa-c1',
    )
  })

  it('si falla la consulta de días anteriores lo dice y no lo oculta', async () => {
    const { g, fail } = failingGateway()
    fail.pending = true
    await start('/?qa=demo', g)
    expect(
      await screen.findByText(/No se pudieron cargar los cobros de días anteriores/, {}, { timeout: 5000 }),
    ).toBeInTheDocument()
  })

  it('si fallan las ventas no afirma que todo está cobrado y permite reintentar', async () => {
    const { g, fail } = failingGateway()
    fail.sales = true
    const user = await start('/?qa=demo', g)
    await screen.findByRole('heading', { name: 'Cobros pendientes' })
    const error = await screen.findByText(/No se pudieron cargar los cobros pendientes/, {}, { timeout: 5000 })
    expect(screen.queryByText('Todas las atenciones de hoy están cobradas.')).toBeNull()

    fail.sales = false
    await user.click(within(error.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.queryByText(/No se pudieron cargar los cobros pendientes/)).toBeNull(), {
      timeout: 5000,
    })
  })

  it('si fallan las citas muestra el error en Citas de hoy y en Cobros pendientes', async () => {
    const { g, fail } = failingGateway()
    fail.appointments = true
    await start('/?qa=demo', g)
    expect(await screen.findByText(/No se pudieron cargar las citas de hoy/, {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText(/No se pudieron cargar los cobros pendientes/)).toBeInTheDocument()
    expect(screen.queryByText('No hay citas para hoy.')).toBeNull()
    expect(screen.queryByText('Todas las atenciones de hoy están cobradas.')).toBeNull()
  })
})
