import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import { GatewayProvider } from '@/data/GatewayContext'
import { createQaGateway, QA_CREDENTIALS } from '@/data/qa-gateway'
import { addDays, clinicDateKey } from '@/lib/format'
import { clinicInstant } from '@/lib/clinic-time'
import type { Appointment } from '@/types/domain'
import { WhatsAppPrep } from './AppointmentDetail'

// Hallazgo 8 de la auditoría: aviso de consentimiento también en modo compacto y confirmación explícita.
beforeEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

async function demoAppointment(): Promise<Appointment> {
  const g = createQaGateway()
  await g.auth.signIn(QA_CREDENTIALS.email, QA_CREDENTIALS.password)
  const today = clinicDateKey()
  const list = await g.agenda.appointments({
    from: clinicInstant(addDays(today, -7), '00:00'),
    to: clinicInstant(addDays(today, 14), '00:00'),
  })
  const withPhone = list.find((x) => x.patientPhone)
  if (!withPhone) throw new Error('La demo no tiene citas con teléfono')
  return withPhone
}

function renderPrep(a: Appointment, compact: boolean) {
  const gateway = createQaGateway()
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <GatewayProvider gateway={gateway}>
        <ToastProvider>
          <WhatsAppPrep a={a} compact={compact} />
        </ToastProvider>
      </GatewayProvider>
    </QueryClientProvider>,
  )
}

describe('WhatsApp manual y consentimiento', () => {
  it.each([true, false])(
    'sin consentimiento (compacto: %s) avisa y exige confirmar antes de abrir',
    async (compact) => {
      const a = { ...(await demoAppointment()), whatsappConsent: false }
      renderPrep(a, compact)
      expect(await screen.findByText(/no registró consentimiento/i)).toBeInTheDocument()
      // No hay enlace directo: primero se pide confirmación.
      expect(screen.queryByRole('link', { name: /whatsapp/i })).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: 'Abrir WhatsApp' }))
      const confirm = screen.getByRole('link', { name: /confirmar y abrir whatsapp/i })
      expect(confirm.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\d+\?text=/)
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
      expect(screen.queryByRole('link', { name: /whatsapp/i })).toBeNull()
    },
  )

  it('con consentimiento, el enlace se ofrece directamente y sin aviso', async () => {
    const a = { ...(await demoAppointment()), whatsappConsent: true }
    renderPrep(a, true)
    expect(await screen.findByRole('link', { name: 'Abrir WhatsApp' })).toBeInTheDocument()
    expect(screen.queryByText(/no registró consentimiento/i)).toBeNull()
  })
})
