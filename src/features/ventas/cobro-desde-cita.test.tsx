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
  const g = createQaGateway({ assumeAdmin: true })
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

async function start(path: string, gateway = createQaGateway({ assumeAdmin: true })) {
  window.history.replaceState(null, '', path)
  const user = userEvent.setup()
  render(<App gateway={gateway} />)
  await screen.findByRole('heading', { name: 'Ingresar' })
  await user.type(screen.getByLabelText(/Correo electrónico/), QA_CREDENTIALS.email)
  await user.type(screen.getByLabelText(/^Contraseña/), QA_CREDENTIALS.password)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  return user
}

/**
 * Demo con una atención finalizada extra (`qa-old`) de hace 400 días: fuera de los 180 días del
 * Inicio y anterior al primer precio registrado del servicio (no hay tarifa histórica confiable).
 */
function withOldAttention() {
  window.history.replaceState(null, '', '/?qa=demo')
  createQaGateway({ assumeAdmin: true })
  const key = Object.keys(sessionStorage).find((k) => k.startsWith('podolife-qa-state'))!
  const state = JSON.parse(sessionStorage.getItem(key)!)
  const base = state.agenda.appointments.find((a: { id: string }) => a.id === 'qa-c1')
  const shift = (iso: string) => new Date(Date.parse(iso) - 399 * 86_400_000).toISOString()
  state.agenda.appointments.push({ ...base, id: 'qa-old', startsAt: shift(base.startsAt), endsAt: shift(base.endsAt) })
  sessionStorage.setItem(key, JSON.stringify(state))
  window.history.replaceState(null, '', '/')
  return createQaGateway({ assumeAdmin: true })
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
    const g = createQaGateway({ assumeAdmin: true })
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

describe('Ventas: precio de una atención atrasada', () => {
  const today = clinicDateKey()
  const yesterday = formatDateKey(addDays(today, -1), { day: 'numeric', month: 'short' })

  it('si el precio cambió, sugiere la tarifa del día de la atención y muestra ambas', async () => {
    const g = createQaGateway({ assumeAdmin: true })
    await g.catalog.setServicePrice('qa-sv1', 150, today)
    const user = await start('/ventas?qa=demo&cita=qa-c1', g)
    expect(await screen.findByText(`Cobro de la atención del ${yesterday}`)).toBeInTheDocument()
    const price = await screen.findByLabelText(/^Precio de /)
    expect(price).toHaveValue('100.00')
    expect(screen.getByTestId('tarifa-atencion')).toHaveTextContent(
      `Tarifa del ${yesterday}: C$100.00 · vigente hoy C$150.00`,
    )
    expect(screen.queryByTestId('tarifa-sin-historial')).toBeNull()
    expect(screen.getByRole('button', { name: /^Cobrar C\$100\.00/ })).toBeInTheDocument()

    // Ajuste autorizado: el precio sigue siendo editable y se señala.
    await user.clear(price)
    await user.type(price, '120')
    await user.tab()
    expect(screen.getByTestId('tarifa-atencion')).toHaveTextContent('precio ajustado')
    expect(screen.getByRole('button', { name: /^Cobrar C\$120\.00/ })).toBeInTheDocument()
  })

  it('sin tarifa registrada para esa fecha advierte y exige revisar el precio antes de cobrar', async () => {
    const g = withOldAttention()
    await g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })

    const user = await start('/ventas?cita=qa-old', g)
    expect(await screen.findByText(/^Cobro de la atención del /)).toBeInTheDocument()
    expect(await screen.findByTestId('tarifa-sin-historial')).toHaveTextContent('Se sugiere la tarifa de hoy')
    expect(screen.getByTestId('tarifa-atencion')).toHaveTextContent(/^Sin tarifa registrada para el /)

    await user.click(screen.getByRole('button', { name: /^Cobrar C\$/ }))
    expect(await screen.findByText(/^Revise el precio de la atención del /)).toBeInTheDocument()
    expect(await g.commerce.appointmentSaleId('qa-old')).toBeNull()

    await user.click(screen.getByRole('checkbox', { name: 'Revisé el precio de esta atención' }))
    expect(screen.queryByText(/^Revise el precio de la atención del /)).toBeNull()
  })
})

describe('Expediente: cobros pendientes de cualquier antigüedad', () => {
  it('lista la atención de hace más de 180 días, la marca en el historial y la abre en el punto de venta', async () => {
    const g = withOldAttention()
    const user = await start('/pacientes/qa-pt1', g)
    const region = await screen.findByRole('region', { name: 'Cobros pendientes' }, { timeout: 5000 })
    const links = within(region).getAllByRole('link', { name: /^Cobrar la atención del / })
    // Más antigua primero: la de hace 400 días y la de ayer.
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/ventas?cita=qa-old', '/ventas?cita=qa-c1'])
    expect(within(region).getByText('Atrasado 400 días')).toBeInTheDocument()
    expect(within(region).getByText('Atrasado 1 día')).toBeInTheDocument()
    expect(screen.getAllByText('Cobro pendiente')).toHaveLength(2)

    // En el Inicio no aparece (más de 180 días), pero desde el expediente se carga para cobrar.
    await user.click(links[0]!)
    expect(await screen.findByText(/^Cobro de la atención del /)).toBeInTheDocument()
    expect(await screen.findByTestId('tarifa-sin-historial')).toBeInTheDocument()
  })

  it('sin atenciones por cobrar no muestra la sección', async () => {
    const g = createQaGateway({ assumeAdmin: true })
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
    await start('/pacientes/qa-pt1', g)
    const sales = await screen.findByRole('region', { name: 'Historial de ventas' })
    await waitFor(() => expect(sales).toHaveTextContent('1 venta(s)'))
    // Historial de citas cargado (la atención de ayer figura, ya cobrada).
    await waitFor(() => expect(document.querySelector('a[href*="cita=qa-c1"]')).not.toBeNull())
    expect(screen.queryByRole('region', { name: 'Cobros pendientes' })).toBeNull()
    expect(screen.queryByText('Cobro pendiente')).toBeNull()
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
