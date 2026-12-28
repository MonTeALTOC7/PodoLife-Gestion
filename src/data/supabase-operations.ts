import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  Advance,
  AttendanceSheetRow,
  CashAlert,
  CashCountResult,
  CashSession,
  CashSessionDetail,
  CashSummary,
  Denomination,
  Expense,
  ExpenseObligation,
  PayrollLine,
  PayrollPreviewRow,
  PayrollRun,
  Purchase,
  PurchasesExpensesReport,
  Supplier,
} from '@/types/operations'
import { toAppError } from './errors'
import type { OperationsGateway } from './gateway'

type Row = Record<string, unknown>

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))
const num = (v: unknown) => String(v ?? '0')
const name = (v: unknown) =>
  ((v as { name?: string; full_name?: string } | null)?.name ??
    (v as { full_name?: string } | null)?.full_name ??
    '') as string
const sum = (values: unknown[]) => values.reduce<number>((acc, v) => acc + Number(v ?? 0), 0)
const money = (n: number) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2)

async function run<T>(promise: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  let result: { data: unknown; error: unknown }
  try {
    result = await promise
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  return result.data as T
}

const summaryFromJson = (j: Row): CashSummary => ({
  openingCash: num(j.opening_cash),
  cashIn: num(j.cash_in),
  cashOut: num(j.cash_out),
  expectedCash: num(j.expected_cash),
  byKind: ((j.by_kind as Row[]) ?? []).map((k) => ({
    kind: String(k.kind),
    in: num(k.in),
    out: num(k.out),
    net: num(k.net),
  })),
  byMethod: ((j.by_method as Row[]) ?? []).map((m) => ({
    method: String(m.method),
    kind: String(m.kind),
    in: num(m.in),
    out: num(m.out),
    net: num(m.net),
  })),
  bySource: ((j.by_source as Row[]) ?? []).map((s) => ({
    source: s.source as CashSummary['bySource'][number]['source'],
    count: Number(s.count),
    amount: num(s.amount),
  })),
})

export function createSupabaseOperations(client: SupabaseClient): OperationsGateway {
  return {
    async suppliers() {
      const rows = await run<Row[]>(
        client.from('suppliers').select('id, name, phone, tax_id, notes, is_active').order('name').limit(1000),
      )
      return rows.map(
        (r): Supplier => ({
          id: r.id as string,
          name: r.name as string,
          phone: str(r.phone),
          taxId: str(r.tax_id),
          notes: str(r.notes),
          isActive: Boolean(r.is_active),
        }),
      )
    },
    async saveSupplier(id, input) {
      return run<string>(
        client.rpc('save_supplier', {
          p_id: id,
          p_name: input.name,
          p_phone: input.phone ?? null,
          p_tax_id: input.taxId ?? null,
          p_notes: input.notes ?? null,
          p_is_active: input.isActive ?? true,
        }),
      )
    },

    async expenses({ from, to }) {
      const rows = await run<Row[]>(
        client
          .from('expenses')
          .select(
            'id, number, branch_id, business_date, category, description, amount, payment_method_id, reference, ' +
              'supplier_id, status, void_reason, created_at, branches(name), payment_methods(name), suppliers(name)',
          )
          .gte('business_date', from)
          .lte('business_date', to)
          .order('created_at', { ascending: false })
          .limit(2000),
      )
      return rows.map(
        (r): Expense => ({
          id: r.id as string,
          number: r.number as string,
          branchId: r.branch_id as string,
          branchName: name(r.branches),
          businessDate: r.business_date as string,
          category: r.category as string,
          description: r.description as string,
          amount: num(r.amount),
          paymentMethodId: r.payment_method_id as string,
          paymentMethodName: name(r.payment_methods),
          reference: str(r.reference),
          supplierId: str(r.supplier_id),
          supplierName: r.suppliers ? name(r.suppliers) : null,
          status: r.status as Expense['status'],
          voidReason: str(r.void_reason),
          createdAt: r.created_at as string,
        }),
      )
    },
    async recordExpense(input) {
      return run<string>(
        client.rpc('record_expense', {
          p_request_id: input.requestId,
          p: {
            branch_id: input.branchId,
            business_date: input.businessDate ?? null,
            category: input.category,
            description: input.description,
            amount: input.amount,
            payment_method_id: input.paymentMethodId,
            reference: input.reference ?? null,
            supplier_id: input.supplierId ?? null,
          },
        }),
      )
    },
    async voidExpense(id, reason) {
      await run(client.rpc('void_expense', { p_id: id, p_reason: reason }))
    },

    async expenseObligations() {
      const rows = await run<Row[]>(
        client
          .from('expense_obligations')
          .select('id, number, business_date, due_date, category, description, amount, status')
          .eq('status', 'pendiente')
          .order('business_date')
          .limit(500),
      )
      return rows.map(
        (r): ExpenseObligation => ({
          id: r.id as string,
          number: r.number as string,
          businessDate: r.business_date as string,
          dueDate: str(r.due_date),
          category: r.category as string,
          description: r.description as string,
          amount: num(r.amount),
          status: r.status as ExpenseObligation['status'],
        }),
      )
    },
    async createExpenseObligation(input) {
      return run<string>(
        client.rpc('create_expense_obligation', {
          p_request_id: input.requestId,
          p: {
            business_date: input.businessDate ?? null,
            due_date: input.dueDate ?? null,
            category: input.category,
            description: input.description,
            amount: input.amount,
            supplier_id: input.supplierId ?? null,
          },
        }),
      )
    },
    async payExpenseObligation(input) {
      return run<string>(
        client.rpc('pay_expense_obligation', {
          p_request_id: input.requestId,
          p_id: input.obligationId,
          p_payment_method_id: input.paymentMethodId,
          p_branch_id: input.branchId,
          p_reference: input.reference ?? null,
        }),
      )
    },
    async voidExpenseObligation(id, reason) {
      await run(client.rpc('void_expense_obligation', { p_id: id, p_reason: reason }))
    },

    async purchases({ from, to }) {
      const rows = await run<Row[]>(
        client
          .from('purchases')
          .select(
            'id, number, supplier_id, branch_id, warehouse_id, business_date, invoice_ref, notes, total, status, ' +
              'void_reason, created_at, suppliers(name), warehouses(name), ' +
              'purchase_lines(line_no, item_id, quantity, unit_cost, line_total, items(name)), ' +
              'purchase_payments(id, entry_type, amount, paid_on, reference, created_at, payment_methods(name))',
          )
          .gte('business_date', from)
          .lte('business_date', to)
          .order('created_at', { ascending: false })
          .limit(1000),
      )
      return rows.map((r): Purchase => {
        const payments = ((r.purchase_payments as Row[]) ?? []).sort((a, b) =>
          String(a.created_at).localeCompare(String(b.created_at)),
        )
        const paid = sum(payments.map((p) => p.amount))
        return {
          id: r.id as string,
          number: r.number as string,
          supplierId: r.supplier_id as string,
          supplierName: name(r.suppliers),
          branchId: r.branch_id as string,
          warehouseId: r.warehouse_id as string,
          warehouseName: name(r.warehouses),
          businessDate: r.business_date as string,
          invoiceRef: str(r.invoice_ref),
          notes: str(r.notes),
          total: num(r.total),
          paid: money(paid),
          balance: r.status === 'anulada' ? '0.00' : money(Number(r.total) - paid),
          status: r.status as Purchase['status'],
          voidReason: str(r.void_reason),
          lines: ((r.purchase_lines as Row[]) ?? [])
            .sort((a, b) => Number(a.line_no) - Number(b.line_no))
            .map((l) => ({
              lineNo: Number(l.line_no),
              itemId: l.item_id as string,
              itemName: name(l.items),
              quantity: num(l.quantity),
              unitCost: num(l.unit_cost),
              lineTotal: num(l.line_total),
            })),
          payments: payments.map((p) => ({
            id: p.id as string,
            entryType: p.entry_type as 'pago' | 'reversa',
            paymentMethodName: name(p.payment_methods),
            amount: num(p.amount),
            paidOn: p.paid_on as string,
            reference: str(p.reference),
          })),
        }
      })
    },
    async recordPurchase(input) {
      return run<string>(
        client.rpc('record_purchase', {
          p_request_id: input.requestId,
          p: {
            supplier_id: input.supplierId,
            warehouse_id: input.warehouseId,
            business_date: input.businessDate ?? null,
            invoice_ref: input.invoiceRef ?? null,
            notes: input.notes ?? null,
            lines: input.lines.map((l) => ({ item_id: l.itemId, quantity: l.quantity, unit_cost: l.unitCost })),
            payments: input.payments.map((p) => ({
              payment_method_id: p.paymentMethodId,
              amount: p.amount,
              reference: p.reference ?? null,
            })),
          },
        }),
      )
    },
    async payPurchase(input) {
      return run<string>(
        client.rpc('record_purchase_payment', {
          p_request_id: input.requestId,
          p_purchase_id: input.purchaseId,
          p_payment_method_id: input.paymentMethodId,
          p_amount: input.amount,
          p_reference: input.reference ?? null,
        }),
      )
    },
    async voidPurchase(id, reason) {
      await run(client.rpc('void_purchase', { p_id: id, p_reason: reason }))
    },
    async purchasesExpensesReport({ from, to, branchId }) {
      const j = await run<Row>(
        client.rpc('report_purchases_expenses', { p_from: from, p_to: to, p_branch_id: branchId ?? null }),
      )
      return {
        expensesTotal: num(j.expenses_total),
        expensesCount: Number(j.expenses_count),
        purchasesTotal: num(j.purchases_total),
        purchasesCount: Number(j.purchases_count),
        byCategory: ((j.by_category as Row[]) ?? []).map((x) => ({
          category: String(x.category),
          count: Number(x.count),
          amount: num(x.amount),
        })),
        bySupplier: ((j.by_supplier as Row[]) ?? []).map((x) => ({
          supplier: String(x.supplier),
          count: Number(x.count),
          amount: num(x.amount),
        })),
        payables: ((j.payables as Row[]) ?? []).map((x) => ({
          purchaseId: String(x.purchase_id),
          number: String(x.number),
          supplier: String(x.supplier),
          date: String(x.date),
          total: num(x.total),
          balance: num(x.balance),
        })),
      } satisfies PurchasesExpensesReport
    },

    async cashSessions() {
      const rows = await run<Row[]>(
        client
          .from('cash_sessions')
          .select(
            'id, number, branch_id, status, opened_at, opening_cash, closed_at, expected_cash, counted_cash, ' +
              'difference, notes, summary, close_kind, branches(name)',
          )
          .order('opened_at', { ascending: false })
          .limit(60),
      )
      return rows
        .map(
          (r): CashSession => ({
            id: r.id as string,
            number: r.number as string,
            branchId: r.branch_id as string,
            branchName: name(r.branches),
            status: r.status as CashSession['status'],
            openedAt: r.opened_at as string,
            openingCash: num(r.opening_cash),
            closedAt: str(r.closed_at),
            expectedCash: str(r.expected_cash),
            countedCash: str(r.counted_cash),
            difference: str(r.difference),
            notes: str(r.notes),
            summary: r.summary ? summaryFromJson(r.summary as Row) : null,
            closeKind: (str(r.close_kind) as CashSession['closeKind']) ?? null,
          }),
        )
        .sort((a, b) => Number(b.status === 'abierta') - Number(a.status === 'abierta'))
    },
    async cashSummary(sessionId) {
      return summaryFromJson(await run<Row>(client.rpc('cash_session_summary', { p_session_id: sessionId })))
    },
    async openCash({ branchId, openingCash, notes }) {
      return run<string>(
        client.rpc('open_cash_session', { p_branch_id: branchId, p_opening_cash: openingCash, p_notes: notes ?? null }),
      )
    },
    async cashMovement(input) {
      return run<string>(
        client.rpc('record_cash_movement', {
          p_request_id: input.requestId,
          p_session_id: input.sessionId,
          p_kind: input.kind,
          p_amount: input.amount,
          p_reason: input.reason,
          p_category: input.category ?? null,
        }),
      )
    },
    async submitCashCount(input) {
      const r = await run<Row>(
        client.rpc('submit_cash_count', {
          p_request_id: input.requestId,
          p_session_id: input.sessionId,
          p_counted_cash: input.countedCash,
          p_denominations: input.denominations ?? null,
          p_justification: input.justification ?? null,
        }),
      )
      return {
        attemptNo: Number(r.attempt_no),
        expectedCash: num(r.expected_cash),
        countedCash: num(r.counted_cash),
        difference: num(r.difference),
        status: r.status as CashCountResult['status'],
      }
    },
    async closeCash({ sessionId, notes }) {
      await run(client.rpc('close_cash_session', { p_session_id: sessionId, p_notes: notes ?? null }))
    },
    async authorizeCashException({ sessionId, note, singleAdmin }) {
      await run(
        client.rpc('authorize_cash_exception_close', {
          p_session_id: sessionId,
          p_authorization_note: note,
          p_single_admin: singleAdmin === true,
        }),
      )
    },
    async cashDetail(sessionId) {
      const j = await run<Row>(client.rpc('cash_session_detail', { p_session_id: sessionId }))
      const dens = (v: unknown) => (Array.isArray(v) ? (v as Denomination[]) : null)
      const alert = j.alert as Row | null
      return {
        openedBy: str(j.opened_by),
        closedBy: str(j.closed_by),
        authorizedBy: str(j.authorized_by),
        authorizedAt: str(j.authorized_at),
        closeKind: (str(j.close_kind) as CashSessionDetail['closeKind']) ?? null,
        exceptionNote: str(j.exception_note),
        finalDenominations: dens(j.final_denominations),
        selfAuthorized: j.self_authorized === true,
        authorizationMode: (str(j.authorization_mode) as CashSessionDetail['authorizationMode']) ?? null,
        attempts: ((j.attempts as Row[]) ?? []).map((a) => ({
          attemptNo: Number(a.attempt_no),
          countedCash: num(a.counted_cash),
          expectedCash: num(a.expected_cash),
          difference: num(a.difference),
          denominations: dens(a.denominations),
          justification: str(a.justification),
          countedBy: str(a.counted_by),
          countedAt: String(a.counted_at),
        })),
        alert: alert
          ? {
              kind: alert.kind as CashAlert['kind'],
              amount: num(alert.amount),
              status: alert.status as CashAlert['status'],
              createdAt: String(alert.created_at),
            }
          : null,
        audit: Array.isArray(j.audit)
          ? (j.audit as Row[]).map((e) => ({
              event: String(e.event),
              at: String(e.at),
              actor: str(e.actor),
              detail: (e.detail as Record<string, unknown>) ?? {},
            }))
          : null,
      }
    },
    async cashAlerts() {
      const rows = await run<Row[]>(client.rpc('pending_cash_alerts'))
      return rows.map(
        (a): CashAlert => ({
          sessionId: String(a.session_id),
          number: String(a.number),
          kind: a.kind as CashAlert['kind'],
          amount: num(a.amount),
          status: a.status as CashAlert['status'],
          createdAt: String(a.created_at),
          detail: str(a.detail),
        }),
      )
    },

    async advances() {
      const rows = await run<Row[]>(
        client
          .from('payroll_advances')
          .select(
            'id, number, staff_id, branch_id, business_date, amount, reference, notes, status, void_reason, ' +
              'staff_members(full_name), payment_methods(name), payroll_advance_deductions(amount, payroll_lines(voided))',
          )
          .order('created_at', { ascending: false })
          .limit(500),
      )
      return rows.map((r): Advance => {
        const deducted = sum(
          ((r.payroll_advance_deductions as Row[]) ?? [])
            .filter((d) => !(d.payroll_lines as { voided?: boolean } | null)?.voided)
            .map((d) => d.amount),
        )
        return {
          id: r.id as string,
          number: r.number as string,
          staffId: r.staff_id as string,
          staffName: name(r.staff_members),
          branchId: r.branch_id as string,
          businessDate: r.business_date as string,
          amount: num(r.amount),
          balance: r.status === 'anulado' ? '0.00' : money(Number(r.amount) - deducted),
          paymentMethodName: name(r.payment_methods),
          reference: str(r.reference),
          notes: str(r.notes),
          status: r.status as Advance['status'],
          voidReason: str(r.void_reason),
        }
      })
    },
    async recordAdvance(input) {
      return run<string>(
        client.rpc('record_advance', {
          p_request_id: input.requestId,
          p: {
            staff_id: input.staffId,
            branch_id: input.branchId,
            amount: input.amount,
            payment_method_id: input.paymentMethodId,
            reference: input.reference ?? null,
            notes: input.notes ?? null,
          },
        }),
      )
    },
    async voidAdvance(id, reason) {
      await run(client.rpc('void_advance', { p_id: id, p_reason: reason }))
    },

    async payrollPreview({ periodStart, periodEnd }) {
      const rows = await run<Row[]>(client.rpc('payroll_preview', { p_start: periodStart, p_end: periodEnd }))
      return rows.map(
        (r): PayrollPreviewRow => ({
          staffId: r.staff_id as string,
          staffName: r.staff_name as string,
          roleTitle: str(r.role_title),
          monthlyBaseSalary: str(r.monthly_base_salary),
          salaryDayDivisor: r.salary_day_divisor === null ? null : Number(r.salary_day_divisor),
          days: str(r.days),
          ordinary: str(r.ordinary),
          payMode: (str(r.pay_mode) as PayrollPreviewRow['payMode']) ?? null,
          commissions: num(r.commissions),
          commissionsServices: num(r.commissions_services ?? 0),
          commissionsProducts: num(r.commissions_products ?? 0),
          commissionsPrior: num(r.commissions_prior ?? 0),
          advancesPending: num(r.advances_pending),
          alreadyPaid: Boolean(r.already_paid),
          attendance: (r.attendance as PayrollPreviewRow['attendance']) ?? { scheduled: 0 },
        }),
      )
    },
    async approvePayroll(input) {
      return run<string>(
        client.rpc('approve_payroll', {
          p_request_id: input.requestId,
          p: {
            period_start: input.periodStart,
            period_end: input.periodEnd,
            notes: input.notes ?? null,
            frequency: input.frequency ?? null,
            lines: input.lines.map((l) => ({
              staff_id: l.staffId,
              days: l.days,
              extras: l.extras ?? 0,
              extras_note: l.extrasNote ?? null,
              bonus: l.bonus ?? 0,
              bonus_note: l.bonusNote ?? null,
              inss: l.inss ?? 0,
              ir: l.ir ?? 0,
              other_deductions: l.otherDeductions ?? 0,
              other_deductions_note: l.otherDeductionsNote ?? null,
              advance_deduction: l.advanceDeduction ?? 0,
              loan: l.loan ?? 0,
              loan_note: l.loanNote ?? null,
            })),
          },
        }),
      )
    },
    async voidPayroll(id, reason) {
      await run(client.rpc('void_payroll', { p_run_id: id, p_reason: reason }))
    },
    async payrollRuns() {
      const rows = await run<Row[]>(
        client
          .from('payroll_runs')
          .select(
            'id, number, period_start, period_end, frequency, status, gross_total, deductions_total, net_total, notes, ' +
              'approved_at, void_reason, payroll_lines(*, payroll_payments(id, amount, paid_on, reference, ' +
              'payment_methods(name)))',
          )
          .order('period_end', { ascending: false })
          .order('approved_at', { ascending: false })
          .limit(48),
      )
      return rows.map(
        (r): PayrollRun => ({
          id: r.id as string,
          number: r.number as string,
          periodStart: r.period_start as string,
          periodEnd: r.period_end as string,
          frequency: (str(r.frequency) as PayrollRun['frequency']) ?? null,
          status: r.status as PayrollRun['status'],
          grossTotal: num(r.gross_total),
          deductionsTotal: num(r.deductions_total),
          netTotal: num(r.net_total),
          notes: str(r.notes),
          approvedAt: r.approved_at as string,
          voidReason: str(r.void_reason),
          lines: ((r.payroll_lines as Row[]) ?? [])
            .map((l): PayrollLine => {
              const payments = (l.payroll_payments as Row[]) ?? []
              return {
                id: l.id as string,
                slipNumber: l.slip_number as string,
                staffId: l.staff_id as string,
                staffName: l.staff_name as string,
                roleTitle: str(l.role_title),
                periodStart: l.period_start as string,
                periodEnd: l.period_end as string,
                monthlyBaseSalary: num(l.monthly_base_salary),
                salaryDayDivisor: Number(l.salary_day_divisor),
                days: num(l.days),
                ordinaryAmount: num(l.ordinary_amount),
                payMode: (str(l.pay_mode) as PayrollLine['payMode']) ?? null,
                commissionsAmount: num(l.commissions_amount),
                commissionsServices: num(l.commissions_services ?? 0),
                commissionsProducts: num(l.commissions_products ?? 0),
                commissionsPrior: num(l.commissions_prior ?? 0),
                extrasAmount: num(l.extras_amount),
                extrasNote: str(l.extras_note),
                bonusAmount: num(l.bonus_amount),
                bonusNote: str(l.bonus_note),
                attendance: (l.attendance as PayrollLine['attendance']) ?? null,
                advancesAmount: num(l.advances_amount),
                loanAmount: num(l.loan_amount ?? 0),
                loanNote: str(l.loan_note),
                inssAmount: num(l.inss_amount ?? 0),
                irAmount: num(l.ir_amount ?? 0),
                otherDeductions: num(l.other_deductions),
                otherDeductionsNote: str(l.other_deductions_note),
                grossAmount: num(l.gross_amount),
                deductionsAmount: num(l.deductions_amount),
                netAmount: num(l.net_amount),
                paid: money(sum(payments.map((p) => p.amount))),
                payments: payments.map((p) => ({
                  id: p.id as string,
                  paymentMethodName: name(p.payment_methods),
                  amount: num(p.amount),
                  paidOn: p.paid_on as string,
                  reference: str(p.reference),
                })),
              }
            })
            .sort((a, b) => a.slipNumber.localeCompare(b.slipNumber)),
        }),
      )
    },
    async attendanceSheet({ periodStart, periodEnd }) {
      const rows = await run<Row[]>(client.rpc('attendance_sheet', { p_start: periodStart, p_end: periodEnd }))
      return rows.map(
        (r): AttendanceSheetRow => ({
          staffId: r.staff_id as string,
          staffName: r.staff_name as string,
          scheduled: r.scheduled as string[],
          locked: r.locked as AttendanceSheetRow['locked'],
          entries: r.entries as AttendanceSheetRow['entries'],
        }),
      )
    },
    async saveAttendance({ staffId, date, status, note }) {
      await run(
        client.rpc('save_attendance', { p_staff_id: staffId, p_date: date, p_status: status, p_note: note ?? null }),
      )
    },
    async managementReport({ from, to }) {
      const j = await run<Row>(client.rpc('report_management', { p_from: from, p_to: to }))
      const r = j.results as Row
      const p = j.pending as Row
      return {
        flows: ((j.flows as Row[]) ?? []).map((f) => ({
          concept: f.concept as string,
          method: f.method as string,
          kind: f.kind as string,
          amount: num(f.amount),
        })),
        results: {
          sales: num(r.sales),
          productCost: num(r.product_cost),
          suppliesCost: num(r.supplies_cost),
          expenses: num(r.expenses),
          salaries: num(r.salaries),
          commissions: num(r.commissions),
          purchases: num(r.purchases),
          linesWithoutCost: Number(r.lines_without_cost),
        },
        pending: {
          payables: num(p.payables),
          salaries: num(p.salaries),
          advances: num(p.advances),
          commissions: num(p.commissions),
          uncollectedVisits: Number(p.uncollected_visits),
          obligations: num(p.obligations),
          withholdings: num(p.withholdings),
        },
      }
    },
    async payrollLineCommissions(lineId) {
      const rows = await run<Row[]>(client.rpc('payroll_line_commissions', { p_line_id: lineId }))
      return (rows ?? []).map((r) => ({
        id: r.entry_id as string,
        businessDate: r.business_date as string,
        saleId: r.sale_id as string,
        saleNumber: r.sale_number as string,
        description: (r.description as string | null) ?? null,
        appliesTo: r.applies_to as 'servicio' | 'producto',
        entryType: r.entry_type as 'devengo' | 'reversa',
        ruleName: r.rule_name as string,
        rate: num(r.rate),
        baseAmount: num(r.base_amount),
        amount: num(r.amount),
        priorPeriod: Boolean(r.prior_period),
      }))
    },
    async profitabilityReport({ from, to }) {
      const j = await run<Row>(client.rpc('report_profitability', { p_from: from, p_to: to }))
      const opt = (v: unknown) => (v === null || v === undefined ? null : String(v))
      const catalogRow = (r: Row) => ({
        itemId: r.item_id as string,
        sku: (r.sku as string | null) ?? null,
        name: r.name as string,
        isManufactured: Boolean(r.is_manufactured),
        currentPrice: opt(r.current_price),
        referenceCost: opt(r.reference_cost),
        referenceCostKind: (r.reference_cost_kind as 'fabricacion' | 'adquisicion' | null) ?? null,
        wholesalePrice: opt(r.wholesale_price),
        manufacturingCost: opt(r.manufacturing_cost),
        acquisitionCost: opt(r.acquisition_cost),
        stockQuantity: opt(r.stock_quantity),
        stockAvgCost: opt(r.stock_avg_cost),
      })
      const t = (j.summary as Row | null) ?? {}
      return {
        summary: {
          salesNet: num(t.sales_net),
          productsNet: num(t.products_net),
          servicesNet: num(t.services_net),
          productsCost: num(t.products_cost),
          suppliesCost: num(t.supplies_cost),
          inventoryCost: num(t.inventory_cost),
          linesWithoutCost: Number(t.lines_without_cost ?? 0),
          netWithoutCost: num(t.net_without_cost),
          suppliesWithoutCost: Number(t.supplies_without_cost ?? 0),
          complete: Boolean(t.complete),
          commissions: num(t.commissions),
          expenses: num(t.expenses),
          salaries: num(t.salaries),
          commercialMargin: opt(t.commercial_margin),
          contribution: opt(t.contribution),
          finalResult: opt(t.final_result),
          knownMargin: num(t.known_margin),
        },
        products: ((j.products as Row[]) ?? []).map((r) => ({
          ...catalogRow(r),
          units: num(r.units),
          net: num(r.net),
          cost: opt(r.cost),
          linesWithoutCost: Number(r.lines_without_cost ?? 0),
          netWithoutCost: num(r.net_without_cost),
          margin: opt(r.margin),
          commissions: num(r.commissions),
          contribution: opt(r.contribution),
        })),
        services: ((j.services as Row[]) ?? []).map((r) => ({
          serviceId: r.service_id as string,
          name: r.name as string,
          category: (r.category as string | null) ?? null,
          count: Number(r.count ?? 0),
          net: num(r.net),
          commissions: num(r.commissions),
          contribution: num(r.contribution),
        })),
        catalog: ((j.catalog as Row[]) ?? []).map(catalogRow),
      }
    },
    async itemCosts(itemId) {
      const rows = await run<Row[]>(
        client
          .from('item_costs')
          .select('id, valid_from, cost_kind, unit_cost, wholesale_price, notes')
          .eq('item_id', itemId)
          .order('valid_from', { ascending: false }),
      )
      return (rows ?? []).map((r) => ({
        id: r.id as string,
        validFrom: r.valid_from as string,
        costKind: r.cost_kind as 'fabricacion' | 'adquisicion',
        unitCost: num(r.unit_cost),
        wholesalePrice: r.wholesale_price === null ? null : num(r.wholesale_price),
        notes: (r.notes as string | null) ?? null,
      }))
    },
    async saveItemCost(input) {
      // Costo y clasificación del producto en una sola transacción (función save_item_cost).
      await run(
        client.rpc('save_item_cost', {
          p_item_id: input.itemId,
          p_cost_kind: input.costKind,
          p_valid_from: input.validFrom,
          p_unit_cost: input.unitCost,
          p_wholesale_price: input.wholesalePrice ?? null,
          p_notes: input.notes?.trim() || null,
          p_is_manufactured: input.isManufactured ?? null,
        }),
      )
    },
    async payPayroll(input) {
      return run<string>(
        client.rpc('record_payroll_payment', {
          p_request_id: input.requestId,
          p_line_id: input.lineId,
          p_payment_method_id: input.paymentMethodId,
          p_amount: input.amount,
          p_branch_id: input.branchId,
          p_reference: input.reference ?? null,
        }),
      )
    },
  }
}
