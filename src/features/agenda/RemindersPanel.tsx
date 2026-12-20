import { useQueryClient } from '@tanstack/react-query'
import { Bell, Check, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/Badge'
import { IconButton } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { queryKeys, useReminders } from '@/data/queries'
import { clinicInstant, clinicParts, clinicTime } from '@/lib/clinic-time'
import { addDays, clinicDateKey, formatDateKey } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import type { Reminder } from '@/types/domain'
import { WhatsAppPrep } from './AppointmentDetail'
import { offsetLabel } from './status-style'

/**
 * Recordatorios internos: aparecen cuando vencen; la persona prepara el WhatsApp (envío manual)
 * y los marca como enviados o descartados. Nada se envía automáticamente.
 */
export function RemindersPanel({ onOpen }: { onOpen: (appointmentId: string) => void }) {
  const today = clinicDateKey()
  const range = { from: clinicInstant(addDays(today, -1), '00:00'), to: clinicInstant(addDays(today, 3), '00:00') }
  const reminders = useReminders(range)
  const now = useNow(60_000)

  return (
    <Card className="h-fit" data-testid="recordatorios">
      <CardHeader
        icon={<Bell className="size-4" />}
        title="Recordatorios"
        description="Mensajes preparados para envío manual por WhatsApp."
        actions={
          <Link to="/configuracion/recordatorios" className="text-xs font-medium text-teal-700 hover:underline">
            Configurar
          </Link>
        }
      />
      <QueryState query={reminders}>
        {(rows) => {
          const active = rows.filter(
            (r) =>
              r.status === 'pendiente' &&
              (r.appointment.status === 'programada' || r.appointment.status === 'confirmada') &&
              new Date(r.appointment.startsAt).getTime() > now,
          )
          const due = active.filter((r) => new Date(r.dueAt).getTime() <= now)
          const upcoming = active.filter((r) => new Date(r.dueAt).getTime() > now).slice(0, 8)
          const done = rows.filter((r) => r.status === 'enviado' || r.status === 'descartado')
          if (!due.length && !upcoming.length) {
            return (
              <EmptyState
                compact
                title="Sin recordatorios pendientes"
                description={
                  done.length ? `${done.length} atendido(s) recientemente.` : 'Se generan al agendar citas futuras.'
                }
              />
            )
          }
          return (
            <div className="flex flex-col">
              {due.length > 0 && (
                <Group title="Para enviar ahora" count={due.length} tone="warning">
                  {due.map((r) => (
                    <ReminderRow key={r.id} r={r} due onOpen={onOpen} />
                  ))}
                </Group>
              )}
              {upcoming.length > 0 && (
                <Group title="Próximos" count={upcoming.length} tone="neutral">
                  {upcoming.map((r) => (
                    <ReminderRow key={r.id} r={r} due={false} onOpen={onOpen} />
                  ))}
                </Group>
              )}
            </div>
          )
        }}
      </QueryState>
    </Card>
  )
}

function Group({
  title,
  count,
  tone,
  children,
}: {
  title: string
  count: number
  tone: 'warning' | 'neutral'
  children: React.ReactNode
}) {
  return (
    <section className="border-b border-line last:border-b-0">
      <h3 className="flex items-center gap-2 px-5 pt-3 pb-1 text-xs font-semibold tracking-wide text-ink-500 uppercase">
        {title} <Badge tone={tone}>{count}</Badge>
      </h3>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  )
}

function ReminderRow({ r, due, onOpen }: { r: Reminder; due: boolean; onOpen: (id: string) => void }) {
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const a = r.appointment
  const mark = async (status: 'enviado' | 'descartado') => {
    setBusy(true)
    try {
      await g.agenda.setReminderStatus(r.id, status, status === 'enviado' ? 'whatsapp' : null)
      toast.success(status === 'enviado' ? 'Recordatorio marcado como enviado' : 'Recordatorio descartado')
    } catch (error) {
      toast.error('No se actualizó el recordatorio', toAppError(error).message)
    } finally {
      setBusy(false)
      await qc.invalidateQueries({ queryKey: queryKeys.reminders })
    }
  }
  return (
    <li className="flex flex-col gap-2 px-5 py-3">
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={() => onOpen(a.id)} className="min-w-0 text-left">
          <span className="block truncate text-sm font-medium text-ink-900 hover:underline">{a.patientName}</span>
          <span className="block text-xs text-ink-500 first-letter:uppercase">
            {formatDateKey(clinicParts(a.startsAt).dateKey, { weekday: 'short', day: 'numeric', month: 'short' })}{' '}
            {clinicTime(a.startsAt)} · {a.serviceName}
          </span>
        </button>
        <Badge tone={due ? 'warning' : 'neutral'}>{offsetLabel(r.offsetMinutes)}</Badge>
      </div>
      {due && (
        <div className="flex flex-wrap items-center gap-2">
          <WhatsAppPrep a={a} compact />
          <IconButton
            label={`Marcar enviado: ${a.patientName}`}
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => mark('enviado')}
          >
            <Check className="size-4" />
          </IconButton>
          <IconButton
            label={`Descartar recordatorio: ${a.patientName}`}
            size="sm"
            disabled={busy}
            onClick={() => mark('descartado')}
          >
            <X className="size-4" />
          </IconButton>
        </div>
      )}
      {!due && (
        <p className="text-xs text-ink-500">
          Vence {formatDateKey(clinicParts(r.dueAt).dateKey, { weekday: 'short', day: 'numeric' })} a las{' '}
          {clinicTime(r.dueAt)}
        </p>
      )}
    </li>
  )
}
