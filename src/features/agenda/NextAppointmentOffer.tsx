import { useAuth } from '@/auth/AuthContext'
import { CalendarCheck, CalendarPlus } from 'lucide-react'
import { Link } from 'react-router'
import { usePatientAppointments } from '@/data/queries'
import { clinicParts, clinicTime } from '@/lib/clinic-time'
import { formatDateKey } from '@/lib/format'
import { useNow } from '@/lib/useNow'
import { followUpHref, upcomingAppointment, type FollowUpSource } from './follow-up'

/**
 * Ofrece agendar la próxima cita del paciente después de atenderlo o cobrarle. Si ya tiene una
 * cita futura, la muestra en lugar de volver a ofrecerla (así no se duplica el aviso entre la
 * agenda y el punto de venta).
 */
export function NextAppointmentOffer({
  patientId,
  fromAppointmentId = null,
  fallback,
}: {
  patientId: string
  /** Cita atendida: de ella se toman servicio, técnico y sucursal. */
  fromAppointmentId?: string | null
  /** Datos a precargar cuando la cita de origen no está en el historial. */
  fallback?: Omit<FollowUpSource, 'patientId'>
}) {
  const canWrite = useAuth().can('agenda.write')
  const history = usePatientAppointments(patientId)
  const now = useNow(60_000)
  if (!history.isSuccess) return null
  const list = history.data
  const next = upcomingAppointment(list, now, fromAppointmentId)
  if (next) {
    return (
      <p className="flex items-start gap-2 text-sm text-ink-700">
        <CalendarCheck className="mt-0.5 size-4 shrink-0 text-leaf-700" aria-hidden />
        <span>
          Próxima cita ya agendada:{' '}
          <span className="font-medium text-ink-900">
            {formatDateKey(clinicParts(next.startsAt).dateKey, { weekday: 'long', day: 'numeric', month: 'long' })} ·{' '}
            {clinicTime(next.startsAt)}
          </span>{' '}
          ({next.serviceName} con {next.staffName}).
        </span>
      </p>
    )
  }
  if (!canWrite) return null
  const source = list.find((a) => a.id === fromAppointmentId)
  const href = followUpHref({
    patientId,
    serviceId: source?.serviceId ?? fallback?.serviceId,
    staffId: source?.staffId ?? fallback?.staffId,
    branchId: source?.branchId ?? fallback?.branchId,
  })
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        to={href}
        className="inline-flex h-10 items-center gap-2 rounded-lg border border-teal-200 bg-surface px-4 text-sm font-medium text-teal-800 shadow-card hover:bg-teal-50"
      >
        <CalendarPlus className="size-4" aria-hidden /> Agendar próxima cita
      </Link>
      <span className="text-xs text-ink-500">Se precargan paciente, servicio y técnico; puede cambiarlos.</span>
    </div>
  )
}
