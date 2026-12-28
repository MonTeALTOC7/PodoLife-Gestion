import { z } from 'zod'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === '' ? null : v))

/** Importe en córdobas: vacío = sin definir; admite «1,250.50». */
export const optionalMoney = z
  .string()
  .trim()
  .transform((v) => v.replace(/^c\$\s*/i, '').replace(/,/g, ''))
  .refine((v) => v === '' || /^\d{1,9}(\.\d{1,2})?$/.test(v), 'Importe no válido: use números con hasta 2 decimales.')
  .transform((v) => (v === '' ? null : Number(v)))

const optionalInt = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), message)
    .transform((v) => (v === '' ? null : Number(v)))

const name = (max: number) =>
  z.string().trim().min(1, 'El nombre es obligatorio.').max(max, `Máximo ${max} caracteres.`)

export const itemSchema = z.object({
  name: name(120),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(v), 'SKU: de 2 a 40 letras, números, punto o guion.')
    .transform((v) => (v === '' ? null : v)),
  kind: z.enum(['producto', 'suministro']),
  unitCode: z.string().min(1, 'Seleccione la unidad.'),
  minStock: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{1,9}(\.\d{1,3})?$/.test(v), 'Cantidad no válida.')
    .transform((v) => (v === '' ? null : Number(v))),
  isActive: z.boolean(),
  salePrice: optionalMoney,
})

export const serviceSchema = z.object({
  name: name(120),
  durationMinutes: optionalInt(5, 600, 'Duración entre 5 y 600 minutos.'),
  isActive: z.boolean(),
  price: optionalMoney,
})

export const staffSchema = z.object({
  fullName: name(160),
  roleTitle: optionalText(80),
  isTechnician: z.boolean(),
  isActive: z.boolean(),
  monthlyBaseSalary: optionalMoney,
  salaryDayDivisor: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 31, 'Divisor entre 1 y 31 días.')
    .transform(Number),
})

export const commissionSchema = z
  .object({
    name: name(120),
    appliesTo: z.enum(['servicio', 'producto', 'equipo']),
    ratePercent: z
      .string()
      .trim()
      .transform((v) => v.replace(',', '.').replace(/\s*%$/, ''))
      .refine((v) => /^\d{1,3}(\.\d{1,4})?$/.test(v) && Number(v) <= 100, 'Porcentaje entre 0 y 100.'),
    serviceId: z.string().transform((v) => (v === '' ? null : v)),
    itemId: z
      .string()
      .optional()
      .transform((v) => (v ? v : null)),
    staffId: z.string().transform((v) => (v === '' ? null : v)),
    validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida.'),
    validTo: z
      .string()
      .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Fecha no válida.')
      .transform((v) => (v === '' ? null : v)),
    notes: optionalText(500),
    isActive: z.boolean(),
  })
  .refine((v) => v.validTo === null || v.validTo >= v.validFrom, {
    path: ['validTo'],
    message: 'El cierre no puede ser anterior al inicio.',
  })
  .transform(({ ratePercent, ...rest }) => ({
    ...rest,
    serviceId: rest.appliesTo === 'servicio' ? rest.serviceId : null,
    itemId: rest.appliesTo === 'producto' ? rest.itemId : null,
    // Fracción exacta con 6 decimales (numeric(7,6) en la base).
    rate: Math.round(Number(ratePercent) * 10_000) / 1_000_000,
  }))

/** Porcentaje legible de una fracción guardada («0.2» → «20»). */
export function percentFromRate(rate: string | number): string {
  const value = Math.round(Number(rate) * 1_000_000) / 10_000
  return String(value)
}
