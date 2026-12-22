import type { Appointment } from '@/types/domain'

/** Datos que se precargan en una cita de seguimiento; todos se pueden cambiar en el formulario. */
export interface FollowUpSource {
  patientId: string
  serviceId?: string | null
  staffId?: string | null
  branchId?: string | null
}

/** Enlace a la agenda con la cita de seguimiento precargada. */
export function followUpHref(src: FollowUpSource): string {
  const p = new URLSearchParams({ nuevo: 'cita', seguimiento: '1', paciente: src.patientId })
  if (src.serviceId) p.set('servicio', src.serviceId)
  if (src.staffId) p.set('tecnico_cita', src.staffId)
  if (src.branchId) p.set('sucursal_cita', src.branchId)
  return `/agenda?${p.toString()}`
}

/** Próxima cita activa (programada o confirmada, aún no terminada) de una lista de citas del paciente. */
export function upcomingAppointment(list: readonly Appointment[], now: number, exceptId?: string | null) {
  return list
    .filter(
      (a) =>
        a.id !== exceptId &&
        (a.status === 'programada' || a.status === 'confirmada') &&
        new Date(a.endsAt).getTime() >= now,
    )
    .toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))[0]
}
