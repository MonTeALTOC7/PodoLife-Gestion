import { z } from 'zod'
import { clinicDateKey } from '@/lib/format'
import type { PatientInput } from '@/types/domain'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === '' ? null : v))

const phone = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\+?[0-9 ()-]{6,24}$/.test(v), 'Teléfono no válido: use números, espacios o guiones.')
  .transform((v) => (v === '' ? null : v))

/** Mismas reglas que las restricciones de public.patients. */
export const patientSchema = z.object({
  fullName: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ' '))
    .refine((v) => v.length >= 2, 'Indique el nombre completo.')
    .refine((v) => v.length <= 160, 'Máximo 160 caracteres.'),
  phone,
  phoneAlt: phone,
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Correo no válido.')
    .transform((v) => (v === '' ? null : v)),
  nationalId: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[A-Z0-9-]{4,24}$/.test(v), 'Identificación: de 4 a 24 letras, números o guiones.')
    .transform((v) => (v === '' ? null : v)),
  birthDate: z
    .string()
    .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Fecha no válida.')
    .refine((v) => v === '' || (v >= '1900-01-01' && v <= clinicDateKey()), 'La fecha no puede ser futura.')
    .transform((v) => (v === '' ? null : v)),
  address: optional(300),
  notes: optional(2000),
  whatsappConsent: z.boolean(),
  isActive: z.boolean(),
}) satisfies z.ZodType<PatientInput, unknown>

export type PatientFormValues = { [K in keyof PatientInput]: PatientInput[K] extends boolean ? boolean : string }

export function patientFormValues(p: Partial<PatientInput> | null): PatientFormValues {
  return {
    fullName: p?.fullName ?? '',
    phone: p?.phone ?? '',
    phoneAlt: p?.phoneAlt ?? '',
    email: p?.email ?? '',
    nationalId: p?.nationalId ?? '',
    birthDate: p?.birthDate ?? '',
    address: p?.address ?? '',
    notes: p?.notes ?? '',
    whatsappConsent: p?.whatsappConsent ?? false,
    isActive: p?.isActive ?? true,
  }
}
