import type { Appointment, AppointmentStatus } from '@/types/domain'

/** Estados de cita que admiten cobro. */
export const CHARGEABLE_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'programada',
  'confirmada',
  'en_atencion',
  'finalizada',
])

export type AppointmentChargeResolution =
  | { kind: 'lista'; appointment: Appointment }
  | { kind: 'no-encontrada' }
  | { kind: 'cobrada'; appointment: Appointment }
  | { kind: 'no-cobrable'; appointment: Appointment }
  | { kind: 'servicio-no-disponible'; appointment: Appointment }

/**
 * Decide si la cita pedida (`/ventas?cita=…`) puede cargarse en el punto de venta.
 * Solo se cobran citas de hoy, en un estado cobrable, sin una venta confirmada y cuyo servicio
 * siga activo en el catálogo.
 */
export function resolveAppointmentCharge(
  id: string,
  todayAppointments: readonly Appointment[],
  chargedAppointmentIds: ReadonlySet<string>,
  activeServiceIds: ReadonlySet<string>,
): AppointmentChargeResolution {
  const appointment = todayAppointments.find((a) => a.id === id)
  if (!appointment) return { kind: 'no-encontrada' }
  if (chargedAppointmentIds.has(id)) return { kind: 'cobrada', appointment }
  if (!CHARGEABLE_STATUSES.has(appointment.status)) return { kind: 'no-cobrable', appointment }
  if (!activeServiceIds.has(appointment.serviceId)) return { kind: 'servicio-no-disponible', appointment }
  return { kind: 'lista', appointment }
}
