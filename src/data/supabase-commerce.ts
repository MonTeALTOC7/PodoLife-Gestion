import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  CommissionEntryRow,
  Kardex,
  KardexRow,
  MovementRow,
  RotationRow,
  Sale,
  SaleLine,
  SalePayment,
  SalesReport,
  SaleSummary,
  StockRow,
} from '@/types/domain'
import { clinicParts } from '@/lib/clinic-time'
import { AppError, toAppError } from './errors'
import type { CommerceGateway } from './gateway'
import { DEFAULT_PAGE_SIZE, fetchAll } from './supabase-agenda'

type Row = Record<string, unknown>

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))
const num = (v: unknown) => String(v ?? '0')

async function rpc<T>(promise: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  let result: { data: unknown; error: unknown }
  try {
    result = await promise
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  return result.data as T
}

const stockFromRow = (r: Row): StockRow => ({
  itemId: r.item_id as string,
  itemName: r.item_name as string,
  sku: str(r.sku),
  kind: r.kind as StockRow['kind'],
  unitName: r.unit_name as string,
  warehouseId: r.warehouse_id as string,
  warehouseName: r.warehouse_name as string,
  branchId: r.branch_id as string,
  branchName: r.branch_name as string,
  quantity: num(r.quantity),
  minStock: str(r.min_stock),
  avgUnitCost: str(r.avg_unit_cost),
  costStatus: r.cost_status as StockRow['costStatus'],
  stockValue: str(r.stock_value),
  salePrice: str(r.sale_price),
  counted: Boolean(r.counted),
  nearestExpiry: str(r.nearest_expiry),
})

const movementFromRow = (r: Row): MovementRow => ({
  id: Number(r.movement_id),
  businessDate: r.business_date as string,
  createdAt: r.created_at as string,
  documentNumber: r.document_number as string,
  kind: r.kind as MovementRow['kind'],
  subtype: (r.subtype as MovementRow['subtype']) ?? null,
  reason: str(r.reason),
  reference: str(r.reference),
  saleNumber: str(r.sale_number),
  itemId: r.item_id as string,
  itemName: r.item_name as string,
  itemKind: r.item_kind as MovementRow['itemKind'],
  warehouseId: r.warehouse_id as string,
  warehouseName: r.warehouse_name as string,
  quantityIn: str(r.quantity_in),
  quantityOut: str(r.quantity_out),
  unitCost: str(r.unit_cost),
  balanceAfter: num(r.balance_after),
})

const SALE_SUMMARY_SELECT =
  'id, number, status, branch_id, patient_id, customer_name, appointment_id, total, business_date, sold_at, ' +
  'branches(name), patients(full_name)'

/**
 * Fecha clínica de la atención de cada venta (solo ventas ligadas a una cita), en lotes acotados.
 * El reporte de comisiones la usa para conservar el vínculo con la atención original.
 */
async function attentionDates(client: SupabaseClient, saleIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(saleIds)]
  const map = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await rpc<Row[]>(
      client
        .from('sales')
        .select('id, appointments(starts_at)')
        .in('id', ids.slice(i, i + 100))
        .not('appointment_id', 'is', null),
    )
    for (const r of rows ?? []) {
      const appt = r.appointments as { starts_at: string } | null
      if (appt?.starts_at) map.set(r.id as string, clinicParts(appt.starts_at).dateKey)
    }
  }
  return map
}

const summaryFromRow = (r: Row): SaleSummary => ({
  id: r.id as string,
  number: r.number as string,
  status: r.status as SaleSummary['status'],
  branchId: r.branch_id as string,
  branchName: ((r.branches as Row | null)?.name as string) ?? '',
  patientId: str(r.patient_id),
  patientName: str((r.patients as Row | null)?.full_name),
  customerName: str(r.customer_name),
  appointmentId: str(r.appointment_id),
  total: num(r.total),
  businessDate: r.business_date as string,
  soldAt: r.sold_at as string,
})

/** Escapa los comodines de LIKE en un texto del usuario. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)

export function createSupabaseCommerce(client: SupabaseClient, pageSize = DEFAULT_PAGE_SIZE): CommerceGateway {
  return {
    async stock(filter = {}) {
      const rows = await fetchAll(
        () =>
          client
            .rpc('report_stock', { p_branch_id: filter.branchId ?? null, p_warehouse_id: filter.warehouseId ?? null })
            .order('item_id')
            .order('warehouse_id'),
        pageSize,
      )
      return rows.map(stockFromRow)
    },
    async postInventory(input) {
      return rpc<string>(
        client.rpc('post_inventory_document', {
          p_request_id: input.requestId,
          p_kind: input.kind,
          p_warehouse_id: input.warehouseId,
          p_lines: input.lines.map((l) => ({
            item_id: l.itemId,
            ...(l.quantity !== undefined ? { quantity: l.quantity } : {}),
            ...(l.counted !== undefined ? { counted: l.counted } : {}),
            ...(l.unitCost !== undefined && l.unitCost !== null ? { unit_cost: l.unitCost } : {}),
          })),
          p_target_warehouse_id: input.targetWarehouseId ?? null,
          p_subtype: input.subtype ?? null,
          p_reason: input.reason ?? null,
          p_reference: input.reference ?? null,
          p_notes: input.notes ?? null,
        }),
      )
    },
    async movements(query) {
      const rows = await fetchAll(
        () =>
          client
            .rpc('report_movements', {
              p_from: query.from,
              p_to: query.to,
              p_warehouse_id: query.warehouseId ?? null,
              p_item_id: query.itemId ?? null,
            })
            .order('movement_id'),
        pageSize,
      )
      return rows.map(movementFromRow)
    },
    async kardex(query) {
      const data = await rpc<Row>(
        client.rpc('report_kardex', {
          p_item_id: query.itemId,
          p_from: query.from,
          p_to: query.to,
          p_warehouse_id: query.warehouseId ?? null,
        }),
      )
      const rows = (data.rows as Row[]).map(
        (r): KardexRow => ({
          id: Number(r.id),
          businessDate: r.business_date as string,
          createdAt: r.created_at as string,
          documentNumber: r.document_number as string,
          kind: r.kind as KardexRow['kind'],
          subtype: (r.subtype as KardexRow['subtype']) ?? null,
          reason: str(r.reason),
          reference: str(r.reference),
          saleNumber: str(r.sale_number),
          warehouseName: r.warehouse_name as string,
          quantity: num(r.quantity),
          unitCost: str(r.unit_cost),
          balance: num(r.balance),
        }),
      )
      return {
        opening: num(data.opening),
        entries: num(data.entries),
        exits: num(data.exits),
        closing: num(data.closing),
        rows,
      } satisfies Kardex
    },
    async confirmSale(input) {
      const sale = {
        branch_id: input.branchId,
        warehouse_id: input.warehouseId,
        patient_id: input.patientId,
        appointment_id: input.appointmentId,
        customer_name: input.customerName,
        notes: input.notes,
        discount_reason: input.discountReason,
        lines: input.lines.map((l) => ({
          kind: l.kind,
          ...(l.kind === 'producto' ? { item_id: l.itemId } : { service_id: l.serviceId }),
          staff_id: l.staffId,
          quantity: l.quantity,
          unit_price: l.unitPrice,
          discount: l.discount,
        })),
        payments: input.payments.map((p) => ({
          payment_method_id: p.paymentMethodId,
          amount: p.amount,
          tendered: p.tendered ?? null,
          reference: p.reference ?? null,
        })),
      }
      return rpc<string>(client.rpc('confirm_sale', { p_request_id: input.requestId, p_sale: sale }))
    },
    async voidSale(id, reason) {
      await rpc(client.rpc('void_sale', { p_sale_id: id, p_reason: reason }))
    },
    async sales(query) {
      const rows = await fetchAll(() => {
        let q = client
          .from('sales')
          .select(SALE_SUMMARY_SELECT as '*')
          .gte('business_date', query.from)
          .lte('business_date', query.to)
        if (query.patientId) q = q.eq('patient_id', query.patientId)
        if (query.status && query.status !== 'todas') q = q.eq('status', query.status)
        const text = query.text?.trim()
        if (text) q = q.or(`number.ilike.%${likeEscape(text)}%,customer_name.ilike.%${likeEscape(text)}%`)
        return q.order('sold_at', { ascending: false }).order('id')
      }, pageSize)
      return rows.map(summaryFromRow)
    },
    async appointmentSaleId(appointmentId) {
      const row = await rpc<Row | null>(
        client.from('sales').select('id').eq('appointment_id', appointmentId).eq('status', 'confirmada').maybeSingle(),
      )
      return row ? (row.id as string) : null
    },
    async sale(id) {
      const data = await rpc<Row | null>(
        client
          .from('sales')
          .select(
            (`${SALE_SUMMARY_SELECT}, warehouse_id, subtotal, discount_total, paid_total, change_total, discount_reason, ` +
              'notes, voided_at, void_reason, ' +
              'sale_lines(line_no, kind, item_id, service_id, description, staff_id, quantity, catalog_price, ' +
              'unit_price, discount, line_total, staff_members(full_name)), ' +
              'sale_payments(line_no, payment_method_id, amount, tendered, reference, payment_methods(name, kind))') as '*',
          )
          .eq('id', id)
          .maybeSingle(),
      )
      if (!data) throw new AppError('not_found', 'No se encontró la venta.')
      const lines = ((data.sale_lines as Row[]) ?? [])
        .map(
          (l): SaleLine => ({
            lineNo: Number(l.line_no),
            kind: l.kind as SaleLine['kind'],
            itemId: str(l.item_id),
            serviceId: str(l.service_id),
            description: l.description as string,
            staffId: str(l.staff_id),
            staffName: str((l.staff_members as Row | null)?.full_name),
            quantity: num(l.quantity),
            catalogPrice: str(l.catalog_price),
            unitPrice: num(l.unit_price),
            discount: num(l.discount),
            lineTotal: num(l.line_total),
          }),
        )
        .sort((a, b) => a.lineNo - b.lineNo)
      const payments = ((data.sale_payments as Row[]) ?? [])
        .map(
          (p): SalePayment => ({
            lineNo: Number(p.line_no),
            paymentMethodId: p.payment_method_id as string,
            methodName: ((p.payment_methods as Row | null)?.name as string) ?? '',
            methodKind: ((p.payment_methods as Row | null)?.kind as SalePayment['methodKind']) ?? 'otro',
            amount: num(p.amount),
            tendered: str(p.tendered),
            reference: str(p.reference),
          }),
        )
        .sort((a, b) => a.lineNo - b.lineNo)
      return {
        ...summaryFromRow(data),
        warehouseId: str(data.warehouse_id),
        subtotal: num(data.subtotal),
        discountTotal: num(data.discount_total),
        paidTotal: num(data.paid_total),
        changeTotal: num(data.change_total),
        discountReason: str(data.discount_reason),
        notes: str(data.notes),
        voidedAt: str(data.voided_at),
        voidReason: str(data.void_reason),
        lines,
        payments,
      } satisfies Sale
    },
    async salesReport(query) {
      const d = await rpc<Row>(
        client.rpc('report_sales', { p_from: query.from, p_to: query.to, p_branch_id: query.branchId ?? null }),
      )
      const s = d.summary as Row
      return {
        summary: {
          operations: Number(s.operations),
          gross: num(s.gross),
          discount: num(s.discount),
          net: num(s.net),
          averageTicket: num(s.average_ticket),
          productsNet: num(s.products_net),
          servicesNet: num(s.services_net),
          productCost: str(s.product_cost),
          productLinesWithoutCost: Number(s.product_lines_without_cost),
          voidedOperations: Number(s.voided_operations),
          voidedTotal: num(s.voided_total),
        },
        byDay: (d.by_day as Row[]).map((r) => ({
          day: r.day as string,
          operations: Number(r.operations),
          gross: num(r.gross),
          discount: num(r.discount),
          net: num(r.net),
        })),
        byPayment: (d.by_payment as Row[]).map((r) => ({
          paymentMethodId: r.payment_method_id as string,
          name: r.name as string,
          operations: Number(r.operations),
          amount: num(r.amount),
        })),
        byStaff: (d.by_staff as Row[]).map((r) => ({
          staffId: r.staff_id as string,
          name: r.name as string,
          services: Number(r.services),
          productUnits: num(r.product_units),
          net: num(r.net),
          commission: num(r.commission),
        })),
        byItem: (d.by_item as Row[]).map((r) => ({
          kind: r.kind as 'producto' | 'servicio',
          id: r.id as string,
          name: r.name as string,
          quantity: num(r.quantity),
          gross: num(r.gross),
          discount: num(r.discount),
          net: num(r.net),
          cost: str(r.cost),
        })),
        byBranch: (d.by_branch as Row[]).map((r) => ({
          branchId: r.branch_id as string,
          name: r.name as string,
          operations: Number(r.operations),
          net: num(r.net),
        })),
      } satisfies SalesReport
    },
    async rotation(query) {
      const rows = await fetchAll(
        () =>
          client
            .rpc('report_rotation', { p_from: query.from, p_to: query.to, p_branch_id: query.branchId ?? null })
            .order('item_id'),
        pageSize,
      )
      return rows
        .map(
          (r): RotationRow => ({
            itemId: r.item_id as string,
            itemName: r.item_name as string,
            sku: str(r.sku),
            unitsSold: num(r.units_sold),
            netSales: num(r.net_sales),
            operations: Number(r.operations),
            currentStock: num(r.current_stock),
          }),
        )
        .sort((a, b) => Number(b.unitsSold) - Number(a.unitsSold) || a.itemName.localeCompare(b.itemName))
    },
    async commissions(query) {
      const rows = await fetchAll(
        () =>
          client
            .rpc('report_commissions', { p_from: query.from, p_to: query.to, p_staff_id: query.staffId ?? null })
            .order('entry_id'),
        pageSize,
      )
      const attention = await attentionDates(
        client,
        rows.map((r) => r.sale_id as string),
      )
      return rows
        .map(
          (r): CommissionEntryRow => ({
            id: r.entry_id as string,
            businessDate: r.business_date as string,
            staffId: r.staff_id as string,
            staffName: r.staff_name as string,
            saleId: r.sale_id as string,
            saleNumber: r.sale_number as string,
            saleStatus: r.sale_status as CommissionEntryRow['saleStatus'],
            description: r.description as string,
            attentionDate: attention.get(r.sale_id as string) ?? null,
            entryType: r.entry_type as CommissionEntryRow['entryType'],
            appliesTo: ((r.applies_to as string | null) ?? 'servicio') as CommissionEntryRow['appliesTo'],
            ruleName: r.rule_name as string,
            ruleValidFrom: r.rule_valid_from as string,
            rate: num(r.rate),
            baseAmount: num(r.base_amount),
            amount: num(r.amount),
          }),
        )
        .sort(
          (a, b) =>
            a.staffName.localeCompare(b.staffName) ||
            a.businessDate.localeCompare(b.businessDate) ||
            a.saleNumber.localeCompare(b.saleNumber),
        )
    },
  }
}
