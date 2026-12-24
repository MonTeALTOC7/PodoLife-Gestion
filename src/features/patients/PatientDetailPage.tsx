import { ArrowLeft, CalendarPlus, History, MessageCircle, Pencil, Phone, Receipt, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { usePatient, usePatientAppointments, useSales } from '@/data/queries'
import { clinicParts, clinicTime } from '@/lib/clinic-time'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import type { Appointment, Patient, SaleSummary } from '@/types/domain'
import { AppointmentStatusBadge } from '../agenda/AppointmentStatusBadge'
import { followUpHref } from '../agenda/follow-up'
import { ActiveBadge } from '../catalogs/StatusBadge'
import { daysSince, uncharged } from '../ventas/appointmentCharge'
import { SaleDialog } from '../ventas/SaleDialog'
import { ClinicalNotes, ClinicalSummary } from './PatientClinical'
import { PatientEditor } from './PatientEditor'
import { useSite } from '@/features/site'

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
  const { can } = useAuth()
  const canSales = can('sales.read')
  const [editing, setEditing] = useState(false)
  const history = usePatientAppointments(p.id)
  const list = history.data ?? []
  // Misma consulta que el historial de ventas (TanStack la comparte): todas las ventas del paciente.
  const sales = usePatientSales(p.id, canSales)
  // Atenciones finalizadas sin venta confirmada, de cualquier antigüedad (el Inicio solo muestra
  // las de los últimos 180 días). Solo se calcula con ambas consultas completas.
  const pending = canSales && history.isSuccess && sales.isSuccess ? uncharged(list, sales.data) : []
  const pendingIds = new Set(pending.map((a) => a.id))
  const counts = Object.fromEntries(
    (['finalizada', 'cancelada', 'no_asistio'] as const).map((s) => [s, list.filter((a) => a.status === s).length]),
  )
  const now = useNow()
  const upcoming = list
    .filter((a) => (a.status === 'programada' || a.status === 'confirmada') && new Date(a.endsAt).getTime() >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]
  // Última atención finalizada: base de la cita de seguimiento (servicio y técnico precargados).
  const lastAttended = list
    .filter((a) => a.status === 'finalizada')
    .toSorted((a, b) => b.startsAt.localeCompare(a.startsAt))[0]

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
          {can('patients.write') && (
            <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
              Editar
            </Button>
          )}
          {can('agenda.write') && p.isActive && lastAttended && (
            <Link
              to={followUpHref(lastAttended)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink-800 shadow-card hover:bg-ink-50"
            >
              <CalendarPlus className="size-4" /> Nueva cita de seguimiento
            </Link>
          )}
          {can('agenda.write') && p.isActive && (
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
        {/* En teléfono y tablet va al final: primero lo que hay que hacer con el paciente. */}
        <ContactCard patient={p} />

        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Mini label="Citas registradas" value={list.length} />
            <Mini label="Atenciones finalizadas" value={counts.finalizada ?? 0} />
            <Mini label="Cancelaciones" value={counts.cancelada ?? 0} />
            <Mini label="Inasistencias" value={counts.no_asistio ?? 0} />
          </div>
          {can('sales.write') && pending.length > 0 && <PendingCharges rows={pending} />}
          {canSales && <AccountSummary patientId={p.id} pendingCount={pending.length} />}
          {!upcoming && lastAttended && can('agenda.write') && p.isActive && (
            <Card className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 text-sm">
              <span className="text-ink-700">Sin próxima cita agendada.</span>
              <Link to={followUpHref(lastAttended)} className="font-medium text-teal-700 hover:underline">
                Programar seguimiento
              </Link>
            </Card>
          )}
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
          <ClinicalSummary patientId={p.id} />
          <ClinicalNotes patientId={p.id} active={p.isActive} />
          <Card>
            <CardHeader
              icon={<History className="size-4" />}
              title="Atenciones y citas"
              description="Servicios realizados y agendados, con su resultado."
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
                      <HistoryRow
                        key={a.id}
                        a={a}
                        pendingCharge={pendingIds.has(a.id)}
                        sale={(sales.data ?? []).find((s) => s.appointmentId === a.id && s.status === 'confirmada')}
                      />
                    ))}
                  </ol>
                )
              }
            </QueryState>
          </Card>
          {canSales && <PatientSales patientId={p.id} />}
        </div>
      </div>
      <PatientEditor open={editing} patient={p} onClose={() => setEditing(false)} />
    </>
  )
}

/** Ventas del paciente (todas las fechas); cada una abre su comprobante. */
const usePatientSales = (patientId: string, enabled = true) =>
  useSales({ from: '2000-01-01', to: clinicDateKey(), patientId, status: 'todas' }, enabled)

/** Pagos y saldo del paciente: lo cobrado, lo anulado y lo que falta por cobrar (calculado de las ventas, sin duplicarlo). */
function AccountSummary({ patientId, pendingCount }: { patientId: string; pendingCount: number }) {
  const sales = usePatientSales(patientId)
  const rows = sales.data ?? []
  const paid = rows.filter((s) => s.status === 'confirmada')
  const total = paid.reduce((a, s) => a + Number(s.total), 0)
  const last = paid.toSorted((a, b) => b.businessDate.localeCompare(a.businessDate))[0]
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Pagos y saldo">
      <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
        <p className="text-xs font-medium text-ink-500">Total pagado</p>
        <p className="mt-1 font-display text-xl font-bold text-ink-900 tabular-nums">{formatCurrency(total)}</p>
        <p className="text-xs text-ink-500">{paid.length} venta(s)</p>
      </div>
      <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
        <p className="text-xs font-medium text-ink-500">Última compra</p>
        <p className="mt-1 text-sm font-semibold text-ink-900">
          {last ? formatDateKey(last.businessDate, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
        </p>
        <p className="text-xs text-ink-500">{last ? `${last.number} · ${formatCurrency(last.total)}` : 'Sin ventas'}</p>
      </div>
      <div
        className={`rounded-2xl border px-4 py-3 shadow-card ${pendingCount > 0 ? 'border-amber-200 bg-amber-50/50' : 'border-line bg-surface'}`}
      >
        <p className="text-xs font-medium text-ink-500">Cobros pendientes</p>
        <p className="mt-1 font-display text-xl font-bold text-ink-900 tabular-nums">{pendingCount}</p>
        <p className="text-xs text-ink-500">{pendingCount > 0 ? 'Atenciones sin cobrar' : 'Al día'}</p>
      </div>
    </div>
  )
}

/** Atenciones finalizadas que siguen sin cobrar; cada una abre el punto de venta con la cita cargada. */
function PendingCharges({ rows }: { rows: Appointment[] }) {
  const today = clinicDateKey()
  return (
    <Card role="region" aria-label="Cobros pendientes" className="border-amber-200 bg-amber-50/40">
      <CardHeader
        icon={<Wallet className="size-4" />}
        title="Cobros pendientes"
        description={`${rows.length} atención(es) finalizada(s) sin cobrar. Se cobran a la tarifa de la fecha de la atención.`}
      />
      <ol className="divide-y divide-amber-100">
        {rows.map((a) => {
          const { dateKey } = clinicParts(a.startsAt)
          const days = daysSince(a.startsAt, today)
          const label = formatDateKey(dateKey, { day: 'numeric', month: 'long', year: 'numeric' })
          const short = formatDateKey(dateKey, { day: 'numeric', month: 'short', year: 'numeric' })
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
              <span className="w-36 shrink-0 text-sm font-medium text-ink-900 tabular-nums">{short}</span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium text-ink-900">{a.serviceName}</span>
                <span className="text-ink-500"> · {a.staffName}</span>
              </span>
              {days > 0 ? (
                <Badge tone="warning">
                  Atrasado {days} {days === 1 ? 'día' : 'días'}
                </Badge>
              ) : (
                <Badge>Hoy</Badge>
              )}
              <Link
                to={`/ventas?cita=${a.id}`}
                aria-label={`Cobrar la atención del ${label}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink-900 px-3 text-sm font-medium text-white hover:bg-ink-800"
              >
                <Wallet className="size-4" aria-hidden /> Cobrar
              </Link>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

function PatientSales({ patientId }: { patientId: string }) {
  const sales = usePatientSales(patientId)
  const [open, setOpen] = useState<string | null>(null)
  const paid = (sales.data ?? []).filter((s) => s.status === 'confirmada')
  const total = paid.reduce((a, s) => a + Number(s.total), 0)
  return (
    <Card role="region" aria-label="Historial de ventas">
      <CardHeader
        icon={<Receipt className="size-4" />}
        title="Historial de ventas"
        description={
          paid.length
            ? `${paid.length} venta(s) pagada(s) por ${formatCurrency(total)}.`
            : 'Servicios y productos cobrados.'
        }
      />
      <QueryState query={sales}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              compact
              title="Sin ventas registradas"
              description="Al cobrar una cita o una venta a este paciente aparecerá aquí con su comprobante."
            />
          ) : (
            <ol className="divide-y divide-line">
              {rows.map((s) => (
                <SaleRow key={s.id} s={s} onOpen={() => setOpen(s.id)} />
              ))}
            </ol>
          )
        }
      </QueryState>
      <SaleDialog saleId={open} onClose={() => setOpen(null)} />
    </Card>
  )
}

function SaleRow({ s, onOpen }: { s: SaleSummary; onOpen: () => void }) {
  const { multiBranch } = useSite()
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-1 px-5 py-3 text-left hover:bg-ink-50 sm:flex-row sm:items-center sm:gap-4"
      >
        <span className="w-36 shrink-0 text-sm font-medium text-ink-900 tabular-nums">
          {formatDateKey(s.businessDate, { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-ink-900">Venta {s.number}</span>
          {multiBranch && <span className="text-ink-500"> · {s.branchName}</span>}
        </span>
        <span className="text-sm font-semibold text-ink-900 tabular-nums">{formatCurrency(s.total)}</span>
        {s.status === 'anulada' ? <Badge tone="danger">Anulada</Badge> : <Badge tone="success">Pagada</Badge>}
      </button>
    </li>
  )
}

function HistoryRow({ a, pendingCharge, sale }: { a: Appointment; pendingCharge: boolean; sale?: SaleSummary }) {
  const { multiBranch } = useSite()
  const { dateKey } = clinicParts(a.startsAt)
  return (
    <li>
      <Link
        to={`/agenda?fecha=${dateKey}&cita=${a.id}`}
        className="flex flex-col gap-1 px-5 py-3 hover:bg-ink-50 sm:flex-row sm:items-center sm:gap-4"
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
            · {a.staffName}
            {multiBranch && ` · ${a.branchName}`}
          </span>
          {a.statusReason && <span className="block text-xs text-ink-500">Motivo: {a.statusReason}</span>}
          {sale && (
            <span className="block text-xs text-ink-500 tabular-nums">
              Cobrado en {sale.number} · {formatCurrency(sale.total)}
            </span>
          )}
        </span>
        <span className="flex flex-wrap gap-1.5">
          <AppointmentStatusBadge status={a.status} />
          {pendingCharge && <Badge tone="warning">Cobro pendiente</Badge>}
        </span>
      </Link>
    </li>
  )
}

/** Solo los datos que existen: una ficha nueva no muestra una columna de rayas. */
function ContactCard({ patient: p }: { patient: Patient }) {
  const items: [string, React.ReactNode][] = [
    [
      'Teléfono',
      p.phone && (
        <a
          href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}
          className="inline-flex items-center gap-1.5 text-teal-700 hover:underline"
        >
          <Phone className="size-3.5" aria-hidden /> {p.phone}
        </a>
      ),
    ],
    ['Teléfono alterno', p.phoneAlt],
    ['Correo', p.email],
    ['Identificación', p.nationalId],
    [
      'Fecha de nacimiento',
      p.birthDate && formatDateKey(p.birthDate, { day: 'numeric', month: 'long', year: 'numeric' }),
    ],
    ['Dirección', p.address],
    ['Observaciones', p.notes && <span className="whitespace-pre-line">{p.notes}</span>],
  ]
  const filled = items.filter(([, value]) => Boolean(value))
  return (
    <Card className="order-last h-fit xl:order-none">
      <CardHeader title="Datos de contacto" />
      {filled.length === 0 ? (
        <p className="px-5 py-4 text-sm text-ink-500">Sin datos de contacto. Agréguelos con «Editar».</p>
      ) : (
        <dl className="grid gap-3 px-5 py-4 text-sm">
          {filled.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-medium text-ink-500">{label}</dt>
              <dd className="mt-0.5 text-ink-900">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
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
