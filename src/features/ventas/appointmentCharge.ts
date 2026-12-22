import { clinicInstant, clinicParts } from '@/lib/clinic-time'
import { addDays } from '@/lib/format'
import type { Appointment, AppointmentStatus } from '@/types/domain'

/** Estados de una cita de HOY que admiten cobro. */
export const CHARGEABLE_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'programada',
  'confirmada',
  'en_atencion',
  'finalizada',
])

/** Días hacia atrás en los que se buscan atenciones sin cobrar, y filas máximas por consulta. */
export const PENDING_LOOKBACK_DAYS = 180
export const PENDING_LIMIT = 30

/** Rango acotado de pendientes anteriores a hoy (instantes de la clínica). */
export function pendingChargesRange(today: string) {
  return {
    from: clinicInstant(addDays(today, -PENDING_LOOKBACK_DAYS), '00:00'),
    before: clinicInstant(today, '00:00'),
    limit: PENDING_LIMIT,
  }
}

/** Días transcurridos desde la atención (0 = hoy). */
export function daysSince(startsAt: string, today: string): number {
  const key = clinicParts(startsAt).dateKey
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${key}T00:00:00Z`)) / 86_400_000)
}

/**
 * ¿La cita admite cobro por su fecha y estado? Hoy: programada, confirmada, en atención o finalizada.
 * Días anteriores: solo atenciones finalizadas (cobro posterior). Días futuros: nunca.
 */
export function chargeableOn(appointment: Pick<Appointment, 'startsAt' | 'status'>, today: string): boolean {
  const key = clinicParts(appointment.startsAt).dateKey
  if (key === today) return CHARGEABLE_STATUSES.has(appointment.status)
  return key < today && appointment.status === 'finalizada'
}

export type AppointmentChargeResolution =
  | { kind: 'lista'; appointment: Appointment }
  | { kind: 'no-encontrada' }
  | { kind: 'cobrada'; appointment: Appointment }
  | { kind: 'no-cobrable'; appointment: Appointment }
  | { kind: 'otro-dia'; appointment: Appointment }
  | { kind: 'servicio-no-disponible'; appointment: Appointment }

/**
 * Decide si la cita pedida (`/ventas?cita=…`) puede cargarse en el punto de venta: sin una venta
 * confirmada, cobrable por fecha y estado (`chargeableOn`) y con su servicio activo en el catálogo.
 * La fecha de la cita no cambia; la venta se registra en la fecha del cobro (la fija la base de datos).
 */
export function resolveAppointmentCharge(
  appointment: Appointment | null,
  today: string,
  charged: boolean,
  activeServiceIds: ReadonlySet<string>,
): AppointmentChargeResolution {
  if (!appointment) return { kind: 'no-encontrada' }
  if (charged) return { kind: 'cobrada', appointment }
  if (appointment.status === 'cancelada' || appointment.status === 'no_asistio')
    return { kind: 'no-cobrable', appointment }
  if (!chargeableOn(appointment, today)) return { kind: 'otro-dia', appointment }
  if (!activeServiceIds.has(appointment.serviceId)) return { kind: 'servicio-no-disponible', appointment }
  return { kind: 'lista', appointment }
}
