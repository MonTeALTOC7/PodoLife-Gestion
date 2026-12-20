import { clinicParts, clinicTime } from '@/lib/clinic-time'
import { formatDateKey } from '@/lib/format'

/**
 * Preparación de mensajes de WhatsApp para envío manual: genera el texto y un enlace
 * https://wa.me/ que abre WhatsApp con el mensaje escrito. No usa APIs ni servicios de pago;
 * la persona revisa y presiona «Enviar» en su propio WhatsApp.
 */
export const TEMPLATE_PLACEHOLDERS = [
  'paciente',
  'servicio',
  'fecha',
  'hora',
  'tecnico',
  'sucursal',
  'clinica',
] as const

export type TemplateVars = Record<(typeof TEMPLATE_PLACEHOLDERS)[number], string>

export function fillTemplate(template: string, vars: TemplateVars): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? vars[key as keyof TemplateVars] : match,
  )
}

export function appointmentVars(
  a: { patientName: string; serviceName: string; startsAt: string; staffName: string; branchName: string },
  clinicName: string,
): TemplateVars {
  return {
    paciente: a.patientName,
    servicio: a.serviceName,
    fecha: formatDateKey(clinicParts(a.startsAt).dateKey, { weekday: 'long', day: 'numeric', month: 'long' }),
    hora: clinicTime(a.startsAt),
    tecnico: a.staffName,
    sucursal: a.branchName,
    clinica: clinicName,
  }
}

/**
 * Número internacional solo con dígitos. Un número local de 8 dígitos recibe el código de país;
 * uno que ya trae prefijo (+ o el código) se respeta. Devuelve null si no parece válido.
 */
export function whatsappNumber(phone: string | null | undefined, countryCode: string): string | null {
  if (!phone) return null
  const trimmed = phone.trim()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length < 7) return null
  if (trimmed.startsWith('+') || trimmed.startsWith('00')) return digits.replace(/^00/, '')
  if (digits.length <= 8) return `${countryCode}${digits}`
  return digits
}

export function whatsappLink(phone: string | null | undefined, countryCode: string, text: string): string | null {
  const number = whatsappNumber(phone, countryCode)
  if (!number) return null
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}
