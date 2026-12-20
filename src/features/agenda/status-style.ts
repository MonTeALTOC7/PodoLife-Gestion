import type { BadgeTone } from '@/components/ui/Badge'
import type { AppointmentStatus } from '@/types/domain'

export const STATUS_TONES: Record<AppointmentStatus, BadgeTone> = {
  programada: 'neutral',
  confirmada: 'teal',
  en_atencion: 'warning',
  finalizada: 'success',
  cancelada: 'danger',
  no_asistio: 'danger',
}

/** Colores de los bloques de cita (contraste AA con el texto ink-900/950). */
export const STATUS_BLOCK: Record<AppointmentStatus, string> = {
  programada: 'border-ink-300 bg-white',
  confirmada: 'border-teal-500 bg-teal-50',
  en_atencion: 'border-amber-500 bg-amber-50',
  finalizada: 'border-leaf-500 bg-leaf-50',
  cancelada: 'border-rose-300 bg-rose-50/70 line-through decoration-rose-400',
  no_asistio: 'border-rose-300 bg-rose-50/70',
}

export const CHANNEL_LABELS = {
  presencial: 'Presencial',
  telefono: 'Teléfono',
  whatsapp: 'WhatsApp',
  otro: 'Otro',
} as const

/** «1 día antes», «2 horas antes»… */
export function offsetLabel(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? '1 día antes' : `${minutes / 1440} días antes`
  if (minutes % 60 === 0) return minutes === 60 ? '1 hora antes' : `${minutes / 60} horas antes`
  return `${minutes} min antes`
}
