import { useAuth } from '@/auth/AuthContext'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  CheckCheck,
  CircleCheck,
  CircleSlash,
  Clock,
  Copy,
  History,
  MessageCircle,
  Play,
  ShoppingBag,
  UserX,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField, TextareaField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { queryKeys, useAppointmentEvents, useAppointmentSaleId, useReminderSettings, useSettings } from '@/data/queries'
import { chargeableOn, daysSince } from '@/features/ventas/appointmentCharge'
import { clinicParts, clinicTime, durationMinutes } from '@/lib/clinic-time'
import { clinicDateKey, formatDateKey, formatDateTime } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import type { Appointment, AppointmentChannel, AppointmentEvent, AppointmentStatus } from '@/types/domain'
import { STATUS_LABELS, transitionBlocker } from './availability'
import { AppointmentStatusBadge } from './AppointmentStatusBadge'
import { followUpHref } from './follow-up'
import { NextAppointmentOffer } from './NextAppointmentOffer'
import { CHANNEL_LABELS } from './status-style'
import { appointmentVars, fillTemplate, whatsappLink } from './whatsapp'
import { useSite } from '@/features/site'

const EVENT_LABELS: Record<AppointmentEvent['event'], string> = {
  creada: 'Cita creada',
  confirmada: 'Confirmada',
  reprogramada: 'Reprogramada',
  iniciada: 'Atención iniciada',
  finalizada: 'Atención finalizada',
  cancelada: 'Cancelada',
  no_asistio: 'Inasistencia registrada',
  editada: 'Datos editados',
}

/** Detalle de cita con acciones de estado, edición, WhatsApp e historial inmutable. */
export function AppointmentDetail({
  appointment,
  onClose,
  onReschedule,
}: {
  appointment: Appointment | null
  onClose: () => void
  onReschedule: (a: Appointment) => void
}) {
  // Se conserva aquí (no en el cuerpo, que se vuelve a montar con cada versión de la cita) para
  // mostrar una sola vez los pasos siguientes a «Finalizar».
  const [finishedId, setFinishedId] = useState<string | null>(null)
  return (
    <Dialog
      open={appointment !== null}
      onClose={onClose}
      size="lg"
      title={appointment ? appointment.patientName : 'Cita'}
      description={
        appointment
          ? `${appointment.serviceName} · ${formatDateKey(clinicParts(appointment.startsAt).dateKey, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })} · ${clinicTime(appointment.startsAt)}–${clinicTime(appointment.endsAt)}`
          : undefined
      }
    >
      {appointment && (
        <DetailBody
          key={`${appointment.id}-${appointment.version}`}
          a={appointment}
          onReschedule={onReschedule}
          onClose={onClose}
          justFinished={finishedId === appointment.id}
          onFinished={() => setFinishedId(appointment.id)}
        />
      )}
    </Dialog>
  )
}

type Pending = 'cancelada' | 'no_asistio' | 'editar' | null

function DetailBody({
  a,
  onReschedule,
  onClose,
  justFinished,
  onFinished,
}: {
  a: Appointment
  onReschedule: (a: Appointment) => void
  onClose: () => void
  justFinished: boolean
  onFinished: () => void
}) {
  const { multiBranch } = useSite()
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const now = useNow(30_000)
  const events = useAppointmentEvents(a.id)
  const [busy, setBusy] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending>(null)
  const [reason, setReason] = useState('')
  const [channel, setChannel] = useState<AppointmentChannel>(a.channel)
  const [notes, setNotes] = useState(a.notes ?? '')
  const [chargeLater, setChargeLater] = useState(false)
  const navigate = useNavigate()
  const today = clinicDateKey()
  const day = clinicParts(a.startsAt).dateKey
  // Hoy: cobrable antes o después de atender. Días anteriores: solo la atención finalizada.
  const { can } = useAuth()
  const canWrite = can('agenda.write')
  const canCharge = can('sales.write') && chargeableOn(a, today)
  const sale = useAppointmentSaleId(canCharge || a.status === 'finalizada' ? a.id : null)
  const charged = sale.isSuccess && sale.data !== null
  // La venta queda vinculada a la cita, al paciente y al técnico; se registra en la fecha del cobro.
  const chargeable = canCharge && sale.isSuccess && !charged
  // Atención terminada sin venta confirmada: se ve en la cita y en «Cobros pendientes» del Inicio.
  const chargePending = a.status === 'finalizada' && chargeable
  const overdue = chargePending && day < today ? daysSince(a.startsAt, today) : 0
  const afterFinish = justFinished && a.status === 'finalizada'
  const offerCharge = afterFinish && chargeable && !chargeLater

  const blocker = (to: AppointmentStatus) => transitionBlocker(a, to, new Date(now))
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: queryKeys.agenda })
    await qc.invalidateQueries({ queryKey: queryKeys.patients })
  }

  async function run(label: string, action: () => Promise<unknown>, success: string, after?: () => void) {
    setBusy(label)
    try {
      await action()
      toast.success(success)
      setPending(null)
      after?.()
      await refresh()
    } catch (error) {
      const err = toAppError(error)
      toast.error(
        err.kind === 'conflict' ? 'La cita cambió en otro dispositivo' : 'No se aplicó el cambio',
        err.message,
      )
      if (err.kind === 'conflict') await refresh()
    } finally {
      setBusy(null)
    }
  }

  const setStatus = (to: AppointmentStatus, why: string | null, success: string, after?: () => void) =>
    run(to, () => g.agenda.setStatus(a.id, a.version, to, why), success, after)

  const actions: {
    to: AppointmentStatus
    label: string
    icon: React.ReactNode
    onClick: () => void
    primary?: boolean
  }[] = [
    {
      to: 'confirmada',
      label: 'Confirmar',
      icon: <CheckCheck className="size-4" />,
      onClick: () => setStatus('confirmada', null, 'Cita confirmada'),
      primary: a.status === 'programada',
    },
    {
      to: 'en_atencion',
      label: 'Iniciar atención',
      icon: <Play className="size-4" />,
      onClick: () => setStatus('en_atencion', null, 'Atención iniciada'),
      primary: a.status === 'confirmada',
    },
    {
      to: 'finalizada',
      label: 'Finalizar',
      icon: <CircleCheck className="size-4" />,
      onClick: () => setStatus('finalizada', null, 'Atención finalizada', onFinished),
      primary: true,
    },
    {
      to: 'no_asistio',
      label: 'No asistió',
      icon: <UserX className="size-4" />,
      onClick: () => setPending('no_asistio'),
    },
    {
      to: 'cancelada',
      label: 'Cancelar cita',
      icon: <CircleSlash className="size-4" />,
      onClick: () => setPending('cancelada'),
    },
  ]
  const available = actions.filter((x) => blocker(x.to) === null)
  const waitingHint = (['en_atencion', 'no_asistio'] as const)
    .map((to) => ({ to, why: blocker(to) }))
    .filter((x) => x.why && !/no permitido/.test(x.why))

  const open = a.status === 'programada' || a.status === 'confirmada'
  const editable = open || a.status === 'en_atencion'

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <AppointmentStatusBadge status={a.status} />
        {a.outsideSchedule && (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-100">
            Sobreturno
          </span>
        )}
        {charged && (
          <span className="rounded-full bg-leaf-50 px-2 py-0.5 text-xs font-medium text-leaf-800 ring-1 ring-leaf-100">
            Cobrada
          </span>
        )}
        {chargePending && (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-100">
            Cobro pendiente
          </span>
        )}
        {overdue > 0 && (
          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-800 ring-1 ring-rose-100">
            {overdue === 1 ? 'Atrasado 1 día' : `Atrasado ${overdue} días`}
          </span>
        )}
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <Info label="Paciente">
          <Link to={`/pacientes/${a.patientId}`} className="font-medium text-teal-700 hover:underline">
            {a.patientName}
          </Link>{' '}
          <span className="text-ink-500 tabular-nums">{a.patientCode}</span>
        </Info>
        <Info label="Teléfono">{a.patientPhone ?? <span className="text-ink-400">—</span>}</Info>
        <Info label="Técnico">{a.staffName}</Info>
        {multiBranch && <Info label="Sucursal">{a.branchName}</Info>}
        <Info label="Duración">{durationMinutes(a.startsAt, a.endsAt)} min</Info>
        <Info label="Canal">{CHANNEL_LABELS[a.channel]}</Info>
        {a.notes && (
          <Info label="Notas" wide>
            <span className="whitespace-pre-line">{a.notes}</span>
          </Info>
        )}
        {a.statusReason && (
          <Info label="Motivo" wide>
            {a.statusReason}
          </Info>
        )}
      </dl>

      {afterFinish && pending === null && (
        <section
          aria-label="Siguiente paso"
          className="flex flex-col gap-3 rounded-xl border border-leaf-100 bg-leaf-50/50 p-4"
        >
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
            <CircleCheck className="size-4 text-leaf-700" aria-hidden /> Atención finalizada
          </p>
          {offerCharge && (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-ink-700">¿Cobra ahora o deja el cobro pendiente?</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="accent"
                  icon={<ShoppingBag className="size-4" />}
                  onClick={() => navigate(`/ventas?cita=${a.id}`)}
                >
                  Cobrar ahora
                </Button>
                <Button variant="secondary" icon={<Clock className="size-4" />} onClick={() => setChargeLater(true)}>
                  Cobrar después
                </Button>
              </div>
              <p className="text-xs text-ink-500">
                Al cobrar se abren el paciente, el servicio, el técnico y el precio; puede agregar más servicios o
                productos.
              </p>
            </div>
          )}
          {chargePending && chargeLater && (
            <p className="text-sm text-ink-700">
              El cobro queda pendiente: lo verá en esta cita y en «Cobros pendientes» del Inicio hasta que se cobre. La
              venta se registrará en la fecha en que se cobre.
            </p>
          )}
          {!offerCharge && <NextAppointmentOffer patientId={a.patientId} fromAppointmentId={a.id} />}
        </section>
      )}

      {(available.length > 0 || open || chargeable || a.status === 'finalizada') && pending === null && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Acciones de la cita">
            {chargeable && !offerCharge && (
              <Button
                variant={a.status === 'finalizada' || a.status === 'en_atencion' ? 'accent' : 'secondary'}
                icon={<ShoppingBag className="size-4" />}
                disabled={busy !== null}
                onClick={() => navigate(`/ventas?cita=${a.id}`)}
              >
                Cobrar
              </Button>
            )}
            {available.map((x) => (
              <Button
                key={x.to}
                variant={
                  x.primary ? 'accent' : x.to === 'cancelada' || x.to === 'no_asistio' ? 'secondary' : 'secondary'
                }
                icon={x.icon}
                loading={busy === x.to}
                disabled={busy !== null}
                onClick={x.onClick}
              >
                {x.label}
              </Button>
            ))}
            {open && canWrite && (
              <Button
                variant="secondary"
                icon={<CalendarClock className="size-4" />}
                disabled={busy !== null}
                onClick={() => onReschedule(a)}
              >
                Reprogramar
              </Button>
            )}
            {a.status === 'finalizada' && !afterFinish && canWrite && (
              <Button
                variant="secondary"
                icon={<CalendarPlus className="size-4" />}
                disabled={busy !== null}
                onClick={() => navigate(followUpHref(a))}
              >
                Cita de seguimiento
              </Button>
            )}
            {editable && canWrite && (
              <Button variant="ghost" disabled={busy !== null} onClick={() => setPending('editar')}>
                Editar canal y notas
              </Button>
            )}
          </div>
          {waitingHint.map((h) => (
            <p key={h.to} className="text-xs text-ink-500">
              {STATUS_LABELS[h.to]}: {h.why}
            </p>
          ))}
        </div>
      )}

      {(pending === 'cancelada' || pending === 'no_asistio') && (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-ink-50/60 p-4">
          <InputField
            label={pending === 'cancelada' ? 'Motivo de la cancelación' : 'Observación (opcional)'}
            required={pending === 'cancelada'}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            hint="Queda en el historial; la cita y sus recordatorios se conservan."
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPending(null)}>
              Volver
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={busy === pending}
              disabled={pending === 'cancelada' && !reason.trim()}
              onClick={() =>
                setStatus(
                  pending,
                  reason.trim() || null,
                  pending === 'cancelada' ? 'Cita cancelada' : 'Inasistencia registrada',
                )
              }
            >
              {pending === 'cancelada' ? 'Cancelar cita' : 'Registrar inasistencia'}
            </Button>
          </div>
        </div>
      )}

      {pending === 'editar' && (
        <div className="grid gap-3 rounded-xl border border-line bg-ink-50/60 p-4 sm:grid-cols-2">
          <SelectField label="Canal" value={channel} onChange={(e) => setChannel(e.target.value as AppointmentChannel)}>
            {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextareaField
            label="Notas"
            value={notes}
            maxLength={1000}
            onChange={(e) => setNotes(e.target.value)}
            containerClassName="sm:col-span-2"
          />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button size="sm" variant="secondary" onClick={() => setPending(null)}>
              Volver
            </Button>
            <Button
              size="sm"
              loading={busy === 'editar'}
              onClick={() =>
                run(
                  'editar',
                  () => g.agenda.updateDetails(a.id, a.version, channel, notes.trim() || null),
                  'Cita actualizada',
                )
              }
            >
              Guardar
            </Button>
          </div>
        </div>
      )}

      {open && <WhatsAppPrep a={a} />}

      <section aria-labelledby="historial-cita">
        <h3 id="historial-cita" className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink-800">
          <History className="size-4" aria-hidden /> Historial
        </h3>
        {events.isPending ? (
          <Spinner label="Cargando historial" />
        ) : (
          <ol className="flex flex-col gap-2 border-l-2 border-line pl-4">
            {(events.data ?? []).map((e) => (
              <li key={e.id} className="text-sm">
                <span className="font-medium text-ink-900">{EVENT_LABELS[e.event]}</span>{' '}
                <span className="text-xs text-ink-500">{formatDateTime(e.createdAt)}</span>
                {e.reason && <span className="block text-xs text-ink-600">Motivo: {e.reason}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
      <div className="flex justify-end">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </div>
  )
}

/**
 * Mensaje de WhatsApp preparado para envío manual (sin API ni costo). Sin consentimiento registrado,
 * el aviso se muestra también en el modo compacto y abrir el mensaje exige una confirmación explícita.
 */
export function WhatsAppPrep({ a, compact = false }: { a: Appointment; compact?: boolean }) {
  const settings = useReminderSettings()
  const clinic = useSettings()
  const toast = useToast()
  const [asking, setAsking] = useState(false)
  if (!settings.data) return null
  const text = fillTemplate(settings.data.whatsappTemplate, appointmentVars(a, clinic.data?.tradeName ?? 'Podo Life'))
  const link = whatsappLink(a.patientPhone, settings.data.countryCode, text)
  const consent = a.whatsappConsent
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Mensaje copiado')
    } catch {
      toast.error('No se pudo copiar', 'Seleccione el texto y cópielo manualmente.')
    }
  }
  const openClass =
    'inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-sm font-medium text-white shadow-card hover:bg-teal-800'
  return (
    <div
      className={
        compact ? 'flex flex-col gap-2' : 'flex flex-col gap-2 rounded-xl border border-teal-100 bg-teal-50/40 p-4'
      }
    >
      {!compact && (
        <p className="flex items-center gap-1.5 text-sm font-semibold text-ink-800">
          <MessageCircle className="size-4 text-teal-700" aria-hidden /> Mensaje de WhatsApp
        </p>
      )}
      {!consent && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
          El paciente no registró consentimiento para WhatsApp.
        </p>
      )}
      {!compact && (
        <p className="rounded-lg bg-surface p-3 text-sm whitespace-pre-line text-ink-800 ring-1 ring-line">{text}</p>
      )}
      {asking && link && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-amber-100 bg-amber-50 p-3 text-xs text-amber-800"
        >
          <p>
            Confirme que el paciente autorizó el contacto por WhatsApp antes de abrir el mensaje. El envío lo hace usted
            manualmente; puede registrar el consentimiento en la ficha del paciente.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className={openClass}
              onClick={() => setAsking(false)}
            >
              <MessageCircle className="size-4" aria-hidden /> Confirmar y abrir WhatsApp
            </a>
            <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!link ? (
          <span className="text-xs text-ink-500">Sin teléfono válido para WhatsApp.</span>
        ) : consent ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className={openClass}>
            <MessageCircle className="size-4" aria-hidden /> Abrir WhatsApp
          </a>
        ) : (
          !asking && (
            <Button size="sm" icon={<MessageCircle className="size-4" />} onClick={() => setAsking(true)}>
              Abrir WhatsApp
            </Button>
          )
        )}
        <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={copy}>
          Copiar mensaje
        </Button>
      </div>
    </div>
  )
}

function Info({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-xs font-medium text-ink-500">{label}</dt>
      <dd className="mt-0.5 text-ink-900">{children}</dd>
    </div>
  )
}
