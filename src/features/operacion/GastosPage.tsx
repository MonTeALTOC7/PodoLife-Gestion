import { useAuth } from '@/auth/AuthContext'
import { Ban, Plus, ReceiptText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PeriodPicker } from '@/components/PeriodPicker'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { InputField } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useCommerceAction, useExpenseObligations, useExpenses } from '@/data/queries'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import { initialPeriod, type PeriodValue } from '@/lib/period'
import { useRequestId } from '@/lib/request-id'
import { getModule } from '@/navigation/modules'
import type { Expense, ExpenseObligation } from '@/types/operations'
import { WITHHOLDING_CATEGORY } from '@/types/operations'
import { parseMoney } from './money'
import { useActiveMethods, useBranchChoice } from './hooks'
import { CashHint } from './CashAvailability'
import { cashShortage, useCashAvailable } from './cash-funds'
import { BranchSelect, MoneyField, PaymentMethodFields, VoidDialog } from './shared'
import { useSearchParams } from 'react-router'

/** Gastos que no son inventario (servicios, limpieza, alquiler…). Lo que se compra para vender o usar va en Compras. */
export function GastosPage() {
  const module = getModule('gastos')
  const [period, setPeriod] = useState<PeriodValue>(() => initialPeriod('mes'))
  const query = useExpenses({ from: period.from, to: period.to })
  const [params, setParams] = useSearchParams()
  // «Nuevo» desde el Inicio o el menú rápido abre el formulario directamente.
  const canWrite = useAuth().can('finance.write')
  const [creating, setCreating] = useState(canWrite && params.get('nuevo') === 'gasto')
  const closeCreate = () => {
    setCreating(false)
    if (params.has('nuevo')) setParams({}, { replace: true })
  }
  const [voiding, setVoiding] = useState<Expense | null>(null)
  const voidExpense = useCommerceAction((g, v: { id: string; reason: string }) =>
    g.operations.voidExpense(v.id, v.reason),
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={module.label}
        description="Luz, agua, alquiler, limpieza y otros pagos. La mercadería se registra en Compras."
        actions={
          canWrite && (
            <Button variant="accent" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              Registrar gasto
            </Button>
          )
        }
      />
      <PendingObligations />
      <Card>
        <div className="border-b border-line p-4">
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
        <QueryState query={query}>
          {(rows) => {
            const active = rows.filter((r) => r.status === 'registrado')
            const total = active.reduce((s, r) => s + Number(r.amount), 0)
            return rows.length === 0 ? (
              <EmptyState
                compact
                icon={<ReceiptText className="size-5" />}
                title="No hay gastos en este período"
                description="Use «Registrar gasto» para anotar un pago."
              />
            ) : (
              <>
                <DataTable<Expense>
                  rows={rows}
                  caption="Gastos registrados"
                  getRowKey={(r) => r.id}
                  columns={[
                    {
                      key: 'desc',
                      header: 'Gasto',
                      primary: true,
                      cell: (r) => (
                        <span className="flex flex-col">
                          <span className="font-medium text-ink-900">{r.description}</span>
                          <span className="text-xs text-ink-500">
                            {r.number} · {r.category}
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: 'date',
                      header: 'Fecha',
                      cell: (r) => formatDateKey(r.businessDate, { day: 'numeric', month: 'short' }),
                    },
                    {
                      key: 'method',
                      header: 'Pago',
                      cell: (r) => r.paymentMethodName + (r.reference ? ` · ${r.reference}` : ''),
                    },
                    {
                      key: 'status',
                      header: 'Estado',
                      cell: (r) =>
                        r.status === 'anulado' ? (
                          <Badge tone="danger">Anulado</Badge>
                        ) : (
                          <Badge tone="success">Pagado</Badge>
                        ),
                    },
                    {
                      key: 'amount',
                      header: 'Monto',
                      className: 'text-right tabular-nums',
                      cell: (r) => (
                        <span className={r.status === 'anulado' ? 'text-ink-500 line-through' : 'font-medium'}>
                          {formatCurrency(r.amount)}
                        </span>
                      ),
                    },
                  ]}
                  actions={(r) =>
                    canWrite &&
                    r.status === 'registrado' && (
                      <IconButton label={`Anular ${r.number}`} onClick={() => setVoiding(r)}>
                        <Ban className="size-4" />
                      </IconButton>
                    )
                  }
                />
                <p className="flex flex-wrap justify-between gap-2 border-t border-line px-5 py-3 text-sm text-ink-600">
                  <span>
                    {active.length} {active.length === 1 ? 'gasto' : 'gastos'}
                  </span>
                  <span className="font-semibold text-ink-900 tabular-nums">Total {formatCurrency(total)}</span>
                </p>
              </>
            )
          }}
        </QueryState>
      </Card>
      <ExpenseDialog open={creating} onClose={closeCreate} />
      <VoidDialog
        open={voiding !== null}
        title={`Anular el gasto ${voiding?.number ?? ''}`}
        explanation="El gasto queda registrado como anulado. Si salió de la caja abierta, el dinero vuelve a la caja."
        onClose={() => setVoiding(null)}
        onConfirm={(reason) => voidExpense.mutateAsync({ id: voiding!.id, reason })}
        done="Gasto anulado"
      />
    </div>
  )
}

function ExpenseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const methods = useActiveMethods()
  const branch = useBranchChoice()
  const toast = useToast()
  const request = useRequestId()
  const recent = useExpenses({ from: '2000-01-01', to: clinicDateKey() })
  const categories = useMemo(
    () =>
      [...new Set([...(recent.data ?? []).map((e) => e.category), WITHHOLDING_CATEGORY])].sort((a, b) =>
        a.localeCompare(b),
      ),
    [recent.data],
  )
  const [later, setLater] = useState(false)
  const [dueDate, setDueDate] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [date, setDate] = useState(clinicDateKey())
  const [error, setError] = useState<string | null>(null)
  const methodId = methodChoice || methods[0]?.id || ''
  const method = methods.find((m) => m.id === methodId)
  const available = useCashAvailable(branch.branch?.id)
  // Un gasto de otra fecha no sale de la caja abierta.
  const drawer = date === clinicDateKey() ? available : null
  const defer = useCommerceAction((g, input: Parameters<typeof g.operations.createExpenseObligation>[0]) =>
    g.operations.createExpenseObligation(input),
  )
  const record = useCommerceAction((g, input: Parameters<typeof g.operations.recordExpense>[0]) =>
    g.operations.recordExpense(input),
  )

  const close = () => {
    setAmount('')
    setCategory('')
    setDescription('')
    setReference('')
    setDate(clinicDateKey())
    setLater(false)
    setDueDate('')
    setError(null)
    request.reset()
    onClose()
  }

  const submit = () => {
    const value = parseMoney(amount)
    if (!value) return setError('Escriba el monto del gasto.')
    if (!category.trim()) return setError('Escriba o elija una categoría.')
    if (!description.trim()) return setError('Describa el gasto.')
    if (later) {
      const pending = {
        businessDate: date,
        dueDate: dueDate || null,
        category: category.trim(),
        description: description.trim(),
        amount: value,
      }
      setError(null)
      defer.mutate(
        { ...pending, requestId: request.idFor(pending) },
        {
          onSuccess: () => {
            toast.success('Gasto pendiente de pago', `${formatCurrency(value)} · ${pending.description}`)
            close()
          },
          onError: (e) => setError(toAppError(e).message),
        },
      )
      return
    }
    if (!branch.branch) return setError('Configure la clínica antes de registrar pagos.')
    const shortage = cashShortage(method, value, drawer)
    if (shortage) return setError(shortage)
    const input = {
      branchId: branch.branch.id,
      businessDate: date,
      category: category.trim(),
      description: description.trim(),
      amount: value,
      paymentMethodId: methodId,
      reference: reference.trim() || null,
    }
    setError(null)
    record.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: () => {
          toast.success('Gasto registrado', `${formatCurrency(value)} · ${input.description}`)
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Registrar gasto"
      description="Un gasto pagado hoy en efectivo sale de la caja abierta. Uno pendiente no mueve dinero."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={record.isPending || defer.isPending} onClick={submit}>
            {later ? 'Guardar como pendiente' : 'Guardar gasto'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <MoneyField label="Monto" required value={amount} onChange={setAmount} autoFocus />
        <InputField
          label="Categoría"
          required
          list="expense-categories"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Ej. Servicios básicos, Limpieza, Alquiler"
        />
        <datalist id="expense-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <InputField
          label="Descripción"
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ej. Recibo de luz de noviembre"
        />
        {category.trim() === WITHHOLDING_CATEGORY && (
          <p className="text-xs text-ink-600">
            Enterar lo retenido no vuelve a contar como gasto: el salario completo ya está en la planilla.
          </p>
        )}
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="mb-1 font-medium text-ink-800">¿Ya se pagó?</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="pago-gasto" checked={!later} onChange={() => setLater(false)} />
            Se paga ahora
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="pago-gasto" checked={later} onChange={() => setLater(true)} />
            Queda pendiente
          </label>
        </fieldset>
        {later ? (
          <InputField
            label="Vence (opcional)"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        ) : (
          <>
            <PaymentMethodFields
              methods={methods}
              methodId={methodId}
              onMethod={setMethodId}
              reference={reference}
              onReference={setReference}
            />
            <CashHint method={method} amount={parseMoney(amount)} available={drawer} />
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <InputField
            label="Fecha"
            type="date"
            max={clinicDateKey()}
            value={date}
            onChange={(e) => setDate(e.target.value || clinicDateKey())}
          />
          <BranchSelect value={branch} />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** Gastos reconocidos y sin pagar: se pagan desde aquí, con los mismos controles que cualquier gasto. */
function PendingObligations() {
  const query = useExpenseObligations()
  const canWrite = useAuth().can('finance.write')
  const [paying, setPaying] = useState<ExpenseObligation | null>(null)
  const [voiding, setVoiding] = useState<ExpenseObligation | null>(null)
  const voidObligation = useCommerceAction((g, v: { id: string; reason: string }) =>
    g.operations.voidExpenseObligation(v.id, v.reason),
  )
  const rows = query.data ?? []
  if (rows.length === 0) return null
  const total = rows.reduce((s, r) => s + Number(r.amount), 0)
  return (
    <Card>
      <h2 className="flex flex-wrap justify-between gap-2 border-b border-line px-5 py-3 font-display text-base font-semibold">
        <span>Pendientes de pago</span>
        <span className="tabular-nums">{formatCurrency(total)}</span>
      </h2>
      <ul className="divide-y divide-line" aria-label="Gastos pendientes de pago">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-ink-900">{r.description}</span>
              <span className="block text-xs text-ink-500">
                {r.number} · {r.category}
                {r.dueDate && ` · vence ${formatDateKey(r.dueDate, { day: 'numeric', month: 'short' })}`}
              </span>
            </span>
            {r.dueDate && r.dueDate < clinicDateKey() && <Badge tone="danger">Vencido</Badge>}
            <span className="font-semibold tabular-nums">{formatCurrency(r.amount)}</span>
            {canWrite && (
              <>
                <Button size="sm" variant="secondary" onClick={() => setPaying(r)}>
                  Pagar
                </Button>
                <IconButton label={`Anular ${r.number}`} onClick={() => setVoiding(r)}>
                  <Ban className="size-4" />
                </IconButton>
              </>
            )}
          </li>
        ))}
      </ul>
      {paying && <PayObligationDialog obligation={paying} onClose={() => setPaying(null)} />}
      <VoidDialog
        open={voiding !== null}
        title={`Anular ${voiding?.number ?? ''}`}
        explanation="La obligación queda registrada como anulada. No se movió dinero."
        onClose={() => setVoiding(null)}
        onConfirm={(reason) => voidObligation.mutateAsync({ id: voiding!.id, reason })}
        done="Obligación anulada"
      />
    </Card>
  )
}

function PayObligationDialog({ obligation, onClose }: { obligation: ExpenseObligation; onClose: () => void }) {
  const methods = useActiveMethods()
  const branch = useBranchChoice()
  const toast = useToast()
  const request = useRequestId()
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const methodId = methodChoice || methods[0]?.id || ''
  const method = methods.find((m) => m.id === methodId)
  const available = useCashAvailable(branch.branch?.id)
  const amount = Number(obligation.amount)
  const pay = useCommerceAction((g, input: Parameters<typeof g.operations.payExpenseObligation>[0]) =>
    g.operations.payExpenseObligation(input),
  )
  const submit = () => {
    if (!branch.branch) return setError('Configure la clínica antes de registrar pagos.')
    const shortage = cashShortage(method, amount, available)
    if (shortage) return setError(shortage)
    const input = {
      obligationId: obligation.id,
      paymentMethodId: methodId,
      branchId: branch.branch.id,
      reference: reference.trim() || null,
    }
    setError(null)
    pay.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: () => {
          toast.success('Pago registrado', `${formatCurrency(amount)} · ${obligation.description}`)
          onClose()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Pagar ${obligation.number}`}
      description={`${obligation.description} · ${formatCurrency(obligation.amount)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={pay.isPending} onClick={submit}>
            Pagar {formatCurrency(obligation.amount)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <PaymentMethodFields
          methods={methods}
          methodId={methodId}
          onMethod={setMethodId}
          reference={reference}
          onReference={setReference}
          label="Origen del dinero"
        />
        <CashHint method={method} amount={amount} available={available} />
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
