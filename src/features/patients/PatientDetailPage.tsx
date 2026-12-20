import { ArrowLeft, CalendarPlus, History, MessageCircle, Pencil, Phone } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { usePatient, usePatientAppointments } from '@/data/queries'
import { clinicParts, clinicTime } from '@/lib/clinic-time'
import { formatDateKey } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import type { Appointment, Patient } from '@/types/domain'
import { STATUS_LABELS } from '../agenda/availability'
import { AppointmentStatusBadge } from '../agenda/AppointmentStatusBadge'
import { ActiveBadge } from '../catalogs/StatusBadge'
import { PatientEditor } from './PatientEditor'

export function PatientDetailPage() {
  const { id = '' } = useParams()
  const patient = usePatient(id)
  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/pacientes"
        className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline"
      >
        <ArrowLeft className="size-4" /> Pacientes
      </Link>
      <QueryState query={patient}>{(p) => <PatientDetail patient={p} />}</QueryState>
    </div>
  )
}

function PatientDetail({ patient: p }: { patient: Patient }) {
  const [editing, setEditing] = useState(false)
  const history = usePatientAppointments(p.id)
  const list = history.data ?? []
  const counts = Object.fromEntries(
    (['finalizada', 'cancelada', 'no_asistio'] as const).map((s) => [s, list.filter((a) => a.status === s).length]),
  )
  const now = useNow()
  const upcoming = list
    .filter((a) => (a.status === 'programada' || a.status === 'confirmada') && new Date(a.endsAt).getTime() >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]

  return (
    <>
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm text-ink-500 tabular-nums">{p.code}</p>
          <h1 className="font-display text-2xl font-bold text-ink-900 md:text-3xl">{p.fullName}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <ActiveBadge active={p.isActive} />
            {p.whatsappConsent && (
              <Badge tone="teal">
                <MessageCircle className="size-3" aria-hidden /> Acepta WhatsApp
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
            Editar
          </Button>
          {p.isActive && (
            <Link
              to={`/agenda?nuevo=cita&paciente=${p.id}`}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink-900 px-4 text-sm font-medium text-white shadow-card hover:bg-ink-800"
            >
              <CalendarPlus className="size-4" /> Agendar cita
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader title="Datos de contacto" />
          <dl className="grid gap-3 px-5 py-4 text-sm">
            <Item label="Teléfono">
              {p.phone ? (
                <a
                  href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1.5 text-teal-700 hover:underline"
                >
                  <Phone className="size-3.5" aria-hidden /> {p.phone}
                </a>
              ) : null}
            </Item>
            <Item label="Teléfono alterno">{p.phoneAlt}</Item>
            <Item label="Correo">{p.email}</Item>
            <Item label="Identificación">{p.nationalId}</Item>
            <Item label="Fecha de nacimiento">
              {p.birthDate ? formatDateKey(p.birthDate, { day: 'numeric', month: 'long', year: 'numeric' }) : null}
            </Item>
            <Item label="Dirección">{p.address}</Item>
            <Item label="Observaciones">{p.notes && <span className="whitespace-pre-line">{p.notes}</span>}</Item>
          </dl>
        </Card>

        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Mini label="Citas registradas" value={list.length} />
            <Mini label="Atenciones finalizadas" value={counts.finalizada ?? 0} />
            <Mini label="Cancelaciones" value={counts.cancelada ?? 0} />
            <Mini label="Inasistencias" value={counts.no_asistio ?? 0} />
          </div>
          {upcoming && (
            <Card className="border-teal-200 bg-teal-50/40 px-5 py-4">
              <p className="text-xs font-semibold tracking-wide text-teal-800 uppercase">Próxima cita</p>
              <p className="mt-1 font-medium text-ink-900 first-letter:uppercase">
                {formatDateKey(clinicParts(upcoming.startsAt).dateKey, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
                {' · '}
                {clinicTime(upcoming.startsAt)} · {upcoming.serviceName} con {upcoming.staffName}
              </p>
            </Card>
          )}
          <Card>
            <CardHeader
              icon={<History className="size-4" />}
              title="Historial de citas"
              description="Servicios agendados y su resultado. Las ventas se vincularán en la fase 3."
            />
            <QueryState query={history}>
              {(rows) =>
                rows.length === 0 ? (
                  <EmptyState
                    compact
                    title="Sin citas registradas"
                    description="Las citas agendadas aparecerán aquí."
                  />
                ) : (
                  <ol className="divide-y divide-line">
                    {rows.map((a) => (
                      <HistoryRow key={a.id} a={a} />
                    ))}
                  </ol>
                )
              }
            </QueryState>
          </Card>
        </div>
      </div>
      <PatientEditor open={editing} patient={p} onClose={() => setEditing(false)} />
    </>
  )
}

function HistoryRow({ a }: { a: Appointment }) {
  const { dateKey } = clinicParts(a.startsAt)
  return (
    <li>
      <Link
        to={`/agenda?fecha=${dateKey}&cita=${a.id}`}
        className="flex flex-col gap-1 px-5 py-3 hover:bg-ink-50 sm:flex-row sm:items-center sm:gap-4"
        aria-label={`${STATUS_LABELS[a.status]}: ${a.serviceName} el ${formatDateKey(dateKey, { day: 'numeric', month: 'long', year: 'numeric' })}`}
      >
        <span className="w-36 shrink-0 text-sm tabular-nums">
          <span className="font-medium text-ink-900">
            {formatDateKey(dateKey, { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>{' '}
          <span className="text-ink-500">{clinicTime(a.startsAt)}</span>
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-ink-900">{a.serviceName}</span>
          <span className="text-ink-500">
            {' '}
            · {a.staffName} · {a.branchName}
          </span>
          {a.statusReason && <span className="block text-xs text-ink-500">Motivo: {a.statusReason}</span>}
        </span>
        <AppointmentStatusBadge status={a.status} />
      </Link>
    </li>
  )
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-ink-500">{label}</dt>
      <dd className="mt-0.5 text-ink-900">{children ?? <span className="text-ink-400">—</span>}</dd>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold text-ink-900 tabular-nums">{value}</p>
    </div>
  )
}
