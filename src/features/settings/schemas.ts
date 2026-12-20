import { z } from 'zod'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === '' ? null : v))

export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Use de 2 a 20 caracteres: letras, números o guiones (sin espacios).')

export const clinicSchema = z.object({
  tradeName: z.string().trim().min(1, 'El nombre comercial es obligatorio.').max(120, 'Máximo 120 caracteres.'),
  legalName: optionalText(160),
  taxId: optionalText(40),
  phone: optionalText(40),
  email: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Correo electrónico no válido.'),
  address: optionalText(300),
  receiptFooter: optionalText(500),
})

export const branchSchema = z.object({
  code: codeSchema,
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(120, 'Máximo 120 caracteres.'),
  address: optionalText(300),
  phone: optionalText(40),
  isActive: z.boolean(),
})

export const warehouseSchema = z.object({
  branchId: z.string().min(1, 'Seleccione la sucursal.'),
  code: codeSchema,
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(120, 'Máximo 120 caracteres.'),
  purpose: z.enum(['venta', 'clinico', 'general']),
  isActive: z.boolean(),
})

export const paymentMethodSchema = z.object({
  code: codeSchema,
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(80, 'Máximo 80 caracteres.'),
  kind: z.enum(['efectivo', 'tarjeta', 'transferencia', 'billetera', 'otro']),
  requiresReference: z.boolean(),
  sortOrder: z.coerce.number().int('Use un número entero.').min(0, 'Debe ser 0 o mayor.').max(999, 'Máximo 999.'),
  isActive: z.boolean(),
})

/** Convierte errores de zod en un mapa campo → mensaje. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '')
    if (key && !out[key]) out[key] = issue.message
  }
  return out
}
