/**
 * Contrato del documento normalizado que recibe public.admin_import_catalog(jsonb).
 * Debe mantenerse alineado con supabase/migrations/20261220000300_carga_inicial.sql.
 */
import { z } from 'zod'

const key = z.string().regex(/^[a-z]+:[a-z0-9-]{1,80}$/, 'source_key inválido')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const money = z.number().finite().nonnegative().multipleOf(0.01)

export const payloadSchema = z
  .object({
    source_name: z.string().min(1),
    source_checksum: z.string().regex(/^[a-f0-9]{64}$/),
    service_categories: z.array(
      z.object({ source_key: key, name: z.string().min(1), sort_order: z.number().int().optional() }),
    ),
    services: z.array(
      z.object({
        source_key: key,
        category_key: key.nullable().optional(),
        name: z.string().min(1),
        description: z.string().nullable().optional(),
        duration_minutes: z.number().int().min(5).max(600).nullable().optional(),
      }),
    ),
    service_prices: z.array(
      z.object({
        source_key: key,
        service_key: key,
        valid_from: isoDate,
        price: money,
        notes: z.string().nullable().optional(),
      }),
    ),
    items: z.array(
      z.object({
        source_key: key,
        sku: z.string().nullable().optional(),
        name: z.string().min(1),
        kind: z.enum(['producto', 'suministro']),
        unit_code: z.string().optional(),
        min_stock: z.number().nonnegative().nullable().optional(),
      }),
    ),
    item_prices: z.array(
      z.object({
        source_key: key,
        item_key: key,
        valid_from: isoDate,
        sale_price: money,
        notes: z.string().nullable().optional(),
      }),
    ),
    staff_members: z.array(
      z.object({
        source_key: key,
        full_name: z.string().min(1),
        role_title: z.string().nullable().optional(),
        is_technician: z.boolean(),
      }),
    ),
    staff_compensation: z.array(
      z.object({
        source_key: key,
        staff_key: key,
        valid_from: isoDate,
        monthly_base_salary: money.nullable(),
        salary_day_divisor: z.number().int().min(1).max(31),
        notes: z.string().nullable().optional(),
      }),
    ),
    commission_rules: z.array(
      z.object({
        source_key: key,
        name: z.string().min(1),
        applies_to: z.enum(['servicio', 'producto', 'equipo']),
        rate: z.number().min(0).max(1),
        service_key: key.nullable().optional(),
        item_key: key.nullable().optional(),
        staff_key: key.nullable().optional(),
        valid_from: isoDate,
        valid_to: isoDate.nullable().optional(),
        notes: z.string().nullable().optional(),
        /** false: propuesta trazable de la fuente, pendiente de confirmar base y activación. */
        is_active: z.boolean().optional(),
      }),
    ),
    review_flags: z.array(
      z.object({
        source_key: key,
        entity: z.enum(['item', 'service', 'staff', 'commission', 'general']),
        entity_key: key.nullable(),
        field: z.string().regex(/^[a-z_]{2,40}$/),
        reason: z.enum(['ausente', 'conflicto', 'variable', 'inferido', 'observado']),
        message: z.string().min(1).max(500),
        observed: z.array(z.number().finite()).max(50),
      }),
    ),
  })
  .superRefine((p, ctx) => {
    const unique = (label: string, keys: string[]) => {
      const seen = new Set<string>()
      for (const k of keys) {
        if (seen.has(k)) ctx.addIssue({ code: 'custom', message: `${label}: source_key duplicado ${k}` })
        seen.add(k)
      }
    }
    unique(
      'services',
      p.services.map((s) => s.source_key),
    )
    unique(
      'items',
      p.items.map((s) => s.source_key),
    )
    unique(
      'staff_members',
      p.staff_members.map((s) => s.source_key),
    )
    unique(
      'review_flags',
      p.review_flags.map((s) => s.source_key),
    )
    const products = new Set(p.items.filter((i) => i.kind === 'producto').map((i) => i.source_key))
    for (const price of p.item_prices) {
      if (!products.has(price.item_key)) {
        ctx.addIssue({
          code: 'custom',
          message: `item_prices: ${price.item_key} no es un producto comercial del documento`,
        })
      }
    }
  })

export type ImportPayload = z.infer<typeof payloadSchema>
export type ReviewFlag = ImportPayload['review_flags'][number]

export function emptyPayload(sourceName: string, checksum: string): ImportPayload {
  return {
    source_name: sourceName,
    source_checksum: checksum,
    service_categories: [],
    services: [],
    service_prices: [],
    items: [],
    item_prices: [],
    staff_members: [],
    staff_compensation: [],
    commission_rules: [],
    review_flags: [],
  }
}

/** Identificador estable a partir de un nombre: sin acentos, minúsculas, guiones. */
export function stableKey(prefix: string, name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${prefix}:${slug || 'sin-nombre'}`
}
