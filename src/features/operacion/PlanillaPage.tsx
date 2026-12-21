import { BrandLogo } from '@/components/BrandLogo'
import { Ban, Banknote, Calculator, HandCoins, Plus, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { usePrint } from '@/components/print/print-context'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { InputField, SelectField } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import {
  useAdvances,
  useCommerceAction,
  usePayrollPreview,
  usePayrollRuns,
  useSettings,
  useStaff,
} from '@/data/queries'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import { useRequestId } from '@/lib/request-id'
import { getModule } from '@/navigation/modules'
import type { ClinicSettings } from '@/types/domain'
import type { Advance, PayrollLine, PayrollRun } from '@/types/operations'
import { parseMoney, payrollNet, payrollPeriods, round2 } from './money'
import { useActiveMethods, useBranchChoice } from './hooks'
import { MoneyField, PaymentMethodFields, VoidDialog } from './shared'

const day = (k: string) => formatDateKey(k, { day: 'numeric', month: 'short', year: 'numeric' })

/** Planilla: cálculo por período desde el salario base y las comisiones, adelantos y comprobantes. */
export function PlanillaPage() {
  const module = getModule('planilla')
  const [tab, setTab] = useState<'planillas' | 'adelantos'>('planillas')
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={module.label}
        description="Calcule el pago del período con salario, comisiones y adelantos; apruébelo, registre el pago e imprima el comprobante de cada persona."
        actions={
          <SegmentedControl
            label="Sección"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'planillas', label: 'Planillas' },
              { value: 'adelantos', label: 'Adelantos' },
            ]}
          />
        }
      />
      {tab === 'planillas' ? <RunsSection /> : <AdvancesSection />}
    </div>
  )
}

// ─── Planillas ───────────────────────────────────────────────────────────────

function RunsSection() {
  const runs = usePayrollRuns()
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const run = (runs.data ?? []).find((r) => r.id === viewing) ?? null
  return (
    <Card>
      <div className="flex justify-end border-b border-line p-4">
        <Button variant="accent" icon={<Calculator className="size-4" />} onClick={() => setCreating(true)}>
          Calcular planilla
        </Button>
      </div>
      <QueryState query={runs}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              compact
              icon={<Calculator className="size-5" />}
              title="Aún no hay planillas"
              description="Use «Calcular planilla» para el mes o la quincena."
            />
          ) : (
            <DataTable<PayrollRun>
              rows={rows}
              caption="Planillas"
              getRowKey={(r) => r.id}
              columns={[
                {
                  key: 'n',
                  header: 'Planilla',
                  primary: true,
                  cell: (r) => (
                    <span className="flex flex-col">
                      <span className="font-medium">{r.number}</span>
                      <span className="text-xs text-ink-500">
                        {day(r.periodStart)} – {day(r.periodEnd)}
                      </span>
                    </span>
                  ),
                },
                { key: 'p', header: 'Personas', cell: (r) => r.lines.length },
                {
                  key: 's',
                  header: 'Estado',
                  cell: (r) => {
                    if (r.status === 'anulada') return <Badge tone="danger">Anulada</Badge>
                    const pending = r.lines.filter((l) => Number(l.paid) < Number(l.netAmount)).length
                    return pending ? (
                      <Badge tone="warning">{pending} por pagar</Badge>
                    ) : (
                      <Badge tone="success">Pagada</Badge>
                    )
                  },
                },
                {
                  key: 't',
                  header: 'Neto',
                  className: 'text-right tabular-nums',
                  cell: (r) => formatCurrency(r.netTotal),
                },
              ]}
              actions={(r) => (
                <Button size="sm" variant="secondary" onClick={() => setViewing(r.id)}>
                  Abrir
                </Button>
              )}
            />
          )
        }
      </QueryState>
      <NewRunDialog open={creating} onClose={() => setCreating(false)} onCreated={setViewing} />
      <RunDialog run={run} onClose={() => setViewing(null)} />
    </Card>
  )
}

interface EditRow {
  days: string
  extras: string
  extrasNote: string
  other: string
  otherNote: string
  advance: string
  include: boolean
}

function NewRunDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const today = clinicDateKey()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [preset, setPreset] = useState<'mes' | 'q1' | 'q2'>('mes')
  const period = payrollPeriods(month)[preset]
  const preview = usePayrollPreview(open ? { periodStart: period.start, periodEnd: period.end } : null)
  const [edits, setEdits] = useState<Record<string, Partial<EditRow>>>({})
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const request = useRequestId()
  const approve = useCommerceAction((g, v: Parameters<typeof g.operations.approvePayroll>[0]) =>
    g.operations.approvePayroll(v),
  )

  const rows = useMemo(
    () =>
      (preview.data ?? []).map((p) => {
        const e: EditRow = {
          days: p.days ?? '0',
          extras: '',
          extrasNote: '',
          other: '',
          otherNote: '',
          advance: p.advancesPending,
          include: !p.alreadyPaid && p.monthlyBaseSalary !== null,
          ...edits[p.staffId],
        }
        const calc =
          p.monthlyBaseSalary !== null && p.salaryDayDivisor
            ? payrollNet({
                monthlyBaseSalary: Number(p.monthlyBaseSalary),
                salaryDayDivisor: p.salaryDayDivisor,
                days: Number(e.days) || 0,
                commissions: Number(p.commissions),
                extras: parseMoney(e.extras) ?? 0,
                advanceDeduction: parseMoney(e.advance) ?? 0,
                otherDeductions: parseMoney(e.other) ?? 0,
              })
            : null
        return { p, e, calc }
      }),
    [preview.data, edits],
  )
  const included = rows.filter((r) => r.e.include && r.calc)
  const total = round2(included.reduce((s, r) => s + r.calc!.net, 0))

  const set = (id: string, patch: Partial<EditRow>) => setEdits((all) => ({ ...all, [id]: { ...all[id], ...patch } }))
  const close = () => {
    setEdits({})
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    setError(null)
    if (included.length === 0) return setError('No hay personas para incluir.')
    const bad = included.find((r) => r.calc!.net < 0)
    if (bad) return setError(`El neto de ${bad.p.staffName} queda negativo.`)
    const input = {
      periodStart: period.start,
      periodEnd: period.end,
      lines: included.map(({ p, e }) => ({
        staffId: p.staffId,
        days: Number(e.days) || 0,
        extras: parseMoney(e.extras) ?? 0,
        extrasNote: e.extrasNote.trim() || null,
        otherDeductions: parseMoney(e.other) ?? 0,
        otherDeductionsNote: e.otherNote.trim() || null,
        advanceDeduction: parseMoney(e.advance) ?? 0,
      })),
    }
    approve.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: (id) => {
          toast.success('Planilla aprobada', `Neto ${formatCurrency(total)}`)
          close()
          onCreated(id)
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      size="xl"
      title="Calcular planilla"
      description="Revise los días y ajuste extras o deducciones. Al aprobar, las comisiones y adelantos quedan liquidados."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={approve.isPending} onClick={submit}>
            Aprobar · {formatCurrency(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <InputField
            label="Mes"
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
          <SegmentedControl
            label="Período"
            value={preset}
            onChange={setPreset}
            options={[
              { value: 'mes', label: 'Mes' },
              { value: 'q1', label: '1.ª quincena' },
              { value: 'q2', label: '2.ª quincena' },
            ]}
          />
          <p className="text-sm text-ink-600">
            {day(period.start)} – {day(period.end)}
          </p>
        </div>
        <QueryState query={preview}>
          {() => (
            <div className="flex flex-col gap-3">
              {rows.map(({ p, e, calc }) => (
                <div
                  key={p.staffId}
                  className={`rounded-xl border p-3 ${e.include && calc ? 'border-line' : 'border-dashed border-ink-200 bg-ink-50'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={e.include && !!calc}
                        disabled={!calc || p.alreadyPaid}
                        onChange={(ev) => set(p.staffId, { include: ev.target.checked })}
                      />
                      {p.staffName}
                      {p.roleTitle && <span className="text-xs font-normal text-ink-500">{p.roleTitle}</span>}
                    </label>
                    {p.alreadyPaid ? (
                      <Badge tone="neutral">Ya está en otra planilla del período</Badge>
                    ) : !calc ? (
                      <Badge tone="warning">Sin salario registrado</Badge>
                    ) : (
                      <span className="font-semibold tabular-nums">Neto {formatCurrency(calc.net)}</span>
                    )}
                  </div>
                  {calc && e.include && !p.alreadyPaid && (
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <InputField
                        label={`Días (de ${p.salaryDayDivisor})`}
                        inputMode="decimal"
                        value={e.days}
                        onChange={(ev) => set(p.staffId, { days: ev.target.value })}
                        hint={`Ordinario ${formatCurrency(calc.ordinary)}`}
                      />
                      <div className="text-sm">
                        <p className="text-ink-500">Comisiones</p>
                        <p className="tabular-nums">{formatCurrency(p.commissions)}</p>
                      </div>
                      <MoneyField label="Extras" value={e.extras} onChange={(v) => set(p.staffId, { extras: v })} />
                      <MoneyField
                        label="Descontar adelantos"
                        value={e.advance}
                        onChange={(v) => set(p.staffId, { advance: v })}
                        hint={`Pendiente ${formatCurrency(p.advancesPending)}`}
                      />
                      <MoneyField
                        label="Otras deducciones"
                        value={e.other}
                        onChange={(v) => set(p.staffId, { other: v })}
                      />
                      {(parseMoney(e.extras) ?? 0) > 0 && (
                        <InputField
                          label="Concepto de extras"
                          value={e.extrasNote}
                          onChange={(ev) => set(p.staffId, { extrasNote: ev.target.value })}
                        />
                      )}
                      {(parseMoney(e.other) ?? 0) > 0 && (
                        <InputField
                          label="Concepto de la deducción"
                          value={e.otherNote}
                          onChange={(ev) => set(p.staffId, { otherNote: ev.target.value })}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
              {rows.length === 0 && <p className="text-sm text-ink-500">No hay personal activo.</p>}
              <Alert tone="info" title="Deducciones de ley">
                INSS, IR y otras retenciones legales no se calculan automáticamente: regístrelas en «Otras deducciones».
              </Alert>
            </div>
          )}
        </QueryState>
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function RunDialog({ run, onClose }: { run: PayrollRun | null; onClose: () => void }) {
  const { print } = usePrint()
  const settings = useSettings()
  const [paying, setPaying] = useState<PayrollLine | null>(null)
  const [voiding, setVoiding] = useState(false)
  const voidRun = useCommerceAction((g, v: { id: string; reason: string }) => g.operations.voidPayroll(v.id, v.reason))
  const hasPayments = run?.lines.some((l) => Number(l.paid) > 0) ?? false
  const printAll = () =>
    run &&
    print(
      <div className="flex flex-col">
        {run.lines.map((l) => (
          <div key={l.id} className="break-after-page pb-6">
            <PaySlip line={l} run={run} settings={settings.data} />
          </div>
        ))}
      </div>,
      `Comprobantes ${run.number}`,
    )
  return (
    <Dialog
      open={run !== null}
      onClose={onClose}
      size="xl"
      title={run ? `Planilla ${run.number}` : 'Planilla'}
      description={run ? `${day(run.periodStart)} – ${day(run.periodEnd)}` : undefined}
      footer={
        run && (
          <>
            {run.status === 'aprobada' && !hasPayments && (
              <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setVoiding(true)}>
                Anular
              </Button>
            )}
            <Button icon={<Printer className="size-4" />} onClick={printAll}>
              Imprimir comprobantes
            </Button>
          </>
        )
      }
    >
      {run && (
        <div className="flex flex-col gap-3">
          {run.status === 'anulada' && (
            <Alert tone="danger" title="Planilla anulada">
              {run.voidReason}
            </Alert>
          )}
          <DataTable<PayrollLine>
            rows={run.lines}
            caption="Comprobantes"
            getRowKey={(l) => l.id}
            columns={[
              {
                key: 'n',
                header: 'Persona',
                primary: true,
                cell: (l) => (
                  <span className="flex flex-col">
                    <span className="font-medium">{l.staffName}</span>
                    <span className="text-xs text-ink-500">
                      {l.slipNumber} · {Number(l.days)} días
                    </span>
                  </span>
                ),
              },
              {
                key: 'g',
                header: 'Bruto',
                className: 'text-right tabular-nums',
                cell: (l) => formatCurrency(l.grossAmount),
              },
              {
                key: 'd',
                header: 'Deducc.',
                className: 'text-right tabular-nums',
                cell: (l) => formatCurrency(l.deductionsAmount),
              },
              {
                key: 't',
                header: 'Neto',
                className: 'text-right tabular-nums font-medium',
                cell: (l) => formatCurrency(l.netAmount),
              },
              {
                key: 'p',
                header: 'Pagado',
                className: 'text-right',
                cell: (l) =>
                  Number(l.paid) >= Number(l.netAmount) ? (
                    <Badge tone="success">Pagado</Badge>
                  ) : (
                    <span className="tabular-nums">{formatCurrency(l.paid)}</span>
                  ),
              },
            ]}
            actions={(l) => (
              <>
                <IconButton
                  label={`Imprimir ${l.slipNumber}`}
                  onClick={() =>
                    print(<PaySlip line={l} run={run} settings={settings.data} />, `Comprobante ${l.slipNumber}`)
                  }
                >
                  <Printer className="size-4" />
                </IconButton>
                {run.status === 'aprobada' && Number(l.paid) < Number(l.netAmount) && (
                  <IconButton label={`Pagar a ${l.staffName}`} onClick={() => setPaying(l)}>
                    <Banknote className="size-4" />
                  </IconButton>
                )}
              </>
            )}
          />
          <p className="text-right font-semibold tabular-nums">Neto total {formatCurrency(run.netTotal)}</p>
        </div>
      )}
      <PayLineDialog line={paying} onClose={() => setPaying(null)} />
      <VoidDialog
        open={voiding}
        title={`Anular ${run?.number ?? ''}`}
        explanation="Las comisiones y adelantos vuelven a quedar pendientes para una nueva planilla. Solo se puede anular si no hay pagos registrados."
        onClose={() => setVoiding(false)}
        onConfirm={(reason) => voidRun.mutateAsync({ id: run!.id, reason })}
        done="Planilla anulada"
      />
    </Dialog>
  )
}

function PayLineDialog({ line, onClose }: { line: PayrollLine | null; onClose: () => void }) {
  const methods = useActiveMethods()
  const branch = useBranchChoice()
  const toast = useToast()
  const request = useRequestId()
  const [amount, setAmount] = useState('')
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const methodId = methodChoice || methods[0]?.id || ''
  const pending = line ? round2(Number(line.netAmount) - Number(line.paid)) : 0
  const action = useCommerceAction((g, v: Parameters<typeof g.operations.payPayroll>[0]) => g.operations.payPayroll(v))
  const close = () => {
    setAmount('')
    setReference('')
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    if (!line || !branch.branch) return
    const value = amount.trim() ? parseMoney(amount) : pending
    if (!value) return setError('Escriba el monto.')
    if (value > pending) return setError(`El pendiente es ${formatCurrency(pending)}.`)
    const input = {
      lineId: line.id,
      paymentMethodId: methodId,
      amount: value,
      branchId: branch.branch.id,
      reference: reference.trim() || null,
    }
    action.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: () => {
          toast.success('Pago registrado', line.staffName)
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  return (
    <Dialog
      open={line !== null}
      onClose={close}
      size="sm"
      title={`Pagar a ${line?.staffName ?? ''}`}
      description={`Pendiente ${formatCurrency(pending)}. Si se paga en efectivo con la caja abierta, sale de la caja.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={action.isPending} onClick={submit}>
            Registrar pago
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <MoneyField
          label="Monto"
          value={amount}
          onChange={setAmount}
          hint="Vacío = pagar todo lo pendiente."
          autoFocus
        />
        <PaymentMethodFields
          methods={methods}
          methodId={methodId}
          onMethod={setMethodId}
          reference={reference}
          onReference={setReference}
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** Comprobante salarial: lo que se pagó y por qué, con espacio para la firma de recibido. */
export function PaySlip({
  line,
  run,
  settings,
}: {
  line: PayrollLine
  run: PayrollRun
  settings: ClinicSettings | undefined
}) {
  const row = (label: string, value: string, note?: string | null) => (
    <tr className="border-b border-ink-100">
      <td className="py-1">
        {label}
        {note && <span className="block text-xs text-ink-500">{note}</span>}
      </td>
      <td className="py-1 text-right tabular-nums">{formatCurrency(value)}</td>
    </tr>
  )
  return (
    <article className="mx-auto w-full max-w-lg text-sm text-ink-900" aria-label={`Comprobante ${line.slipNumber}`}>
      <header className="border-b border-ink-300 pb-2">
        <div className="flex items-start gap-3">
          <BrandLogo className="h-14 shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-lg font-bold">{settings?.tradeName ?? 'Podo Life'}</p>
            {settings?.legalName && <p className="text-xs">{settings.legalName}</p>}
            {settings?.taxId && <p className="text-xs">RUC {settings.taxId}</p>}
            {settings?.address && <p className="text-xs">{settings.address}</p>}
            {settings?.phone && <p className="text-xs">Tel. {settings.phone}</p>}
          </div>
        </div>
        <p className="mt-2 font-semibold">Comprobante de pago salarial {line.slipNumber}</p>
        {run.status === 'anulada' && <p className="font-bold text-rose-700">ANULADO — {run.voidReason}</p>}
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 py-2 text-xs">
        <dt className="text-ink-500">Colaborador</dt>
        <dd className="font-semibold">{line.staffName}</dd>
        <dt className="text-ink-500">Cargo</dt>
        <dd>{line.roleTitle || '—'}</dd>
        <dt className="text-ink-500">Período</dt>
        <dd>
          {day(line.periodStart)} – {day(line.periodEnd)} ({Number(line.days)} días)
        </dd>
        <dt className="text-ink-500">Salario mensual</dt>
        <dd>{formatCurrency(line.monthlyBaseSalary)}</dd>
      </dl>
      <table className="w-full">
        <tbody>
          <tr>
            <td colSpan={2} className="pt-2 text-xs font-semibold uppercase text-ink-500">
              Ingresos
            </td>
          </tr>
          {row('Salario ordinario', line.ordinaryAmount)}
          {Number(line.commissionsAmount) > 0 && row('Comisiones', line.commissionsAmount)}
          {Number(line.extrasAmount) > 0 && row('Extras', line.extrasAmount, line.extrasNote)}
          {row('Total devengado', line.grossAmount)}
          <tr>
            <td colSpan={2} className="pt-2 text-xs font-semibold uppercase text-ink-500">
              Deducciones
            </td>
          </tr>
          {Number(line.advancesAmount) > 0 && row('Adelantos', line.advancesAmount)}
          {Number(line.otherDeductions) > 0 && row('Otras deducciones', line.otherDeductions, line.otherDeductionsNote)}
          {row('Total deducciones', line.deductionsAmount)}
        </tbody>
      </table>
      <p className="mt-2 flex justify-between border-t-2 border-ink-900 pt-2 text-base font-bold">
        <span>Neto a recibir</span>
        <span className="tabular-nums">{formatCurrency(line.netAmount)}</span>
      </p>
      {line.payments.length > 0 && (
        <ul className="mt-2 text-xs text-ink-600">
          {line.payments.map((p) => (
            <li key={p.id}>
              Pagado {formatCurrency(p.amount)} · {p.paymentMethodName} · {day(p.paidOn)}
              {p.reference ? ` · Ref. ${p.reference}` : ''}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-12 grid grid-cols-2 gap-8 text-center text-xs">
        <p className="border-t border-ink-400 pt-1">Entregado por</p>
        <p className="border-t border-ink-400 pt-1">Recibí conforme: {line.staffName}</p>
      </div>
    </article>
  )
}

// ─── Adelantos ───────────────────────────────────────────────────────────────

function AdvancesSection() {
  const advances = useAdvances()
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState<Advance | null>(null)
  const voidAdvance = useCommerceAction((g, v: { id: string; reason: string }) =>
    g.operations.voidAdvance(v.id, v.reason),
  )
  return (
    <Card>
      <div className="flex justify-end border-b border-line p-4">
        <Button variant="accent" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
          Registrar adelanto
        </Button>
      </div>
      <QueryState query={advances}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              compact
              icon={<HandCoins className="size-5" />}
              title="No hay adelantos"
              description="Los adelantos se descuentan en la siguiente planilla."
            />
          ) : (
            <DataTable<Advance>
              rows={rows}
              caption="Adelantos"
              getRowKey={(r) => r.id}
              columns={[
                {
                  key: 'n',
                  header: 'Persona',
                  primary: true,
                  cell: (r) => (
                    <span className="flex flex-col">
                      <span className="font-medium">{r.staffName}</span>
                      <span className="text-xs text-ink-500">
                        {r.number} · {r.paymentMethodName}
                      </span>
                    </span>
                  ),
                },
                { key: 'd', header: 'Fecha', cell: (r) => day(r.businessDate) },
                {
                  key: 's',
                  header: 'Estado',
                  cell: (r) =>
                    r.status === 'anulado' ? (
                      <Badge tone="danger">Anulado</Badge>
                    ) : Number(r.balance) > 0 ? (
                      <Badge tone="warning">Por descontar {formatCurrency(r.balance)}</Badge>
                    ) : (
                      <Badge tone="success">Descontado</Badge>
                    ),
                },
                {
                  key: 'a',
                  header: 'Monto',
                  className: 'text-right tabular-nums',
                  cell: (r) => formatCurrency(r.amount),
                },
              ]}
              actions={(r) =>
                r.status === 'registrado' &&
                r.balance === r.amount && (
                  <IconButton label={`Anular ${r.number}`} onClick={() => setVoiding(r)}>
                    <Ban className="size-4" />
                  </IconButton>
                )
              }
            />
          )
        }
      </QueryState>
      <AdvanceDialog open={creating} onClose={() => setCreating(false)} />
      <VoidDialog
        open={voiding !== null}
        title={`Anular el adelanto ${voiding?.number ?? ''}`}
        explanation="Si se entregó en efectivo con la caja abierta, el dinero vuelve a la caja."
        onClose={() => setVoiding(null)}
        onConfirm={(reason) => voidAdvance.mutateAsync({ id: voiding!.id, reason })}
        done="Adelanto anulado"
      />
    </Card>
  )
}

function AdvanceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const staff = useStaff()
  const methods = useActiveMethods()
  const branch = useBranchChoice()
  const toast = useToast()
  const request = useRequestId()
  const [staffId, setStaffId] = useState('')
  const [amount, setAmount] = useState('')
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const methodId = methodChoice || methods[0]?.id || ''
  const action = useCommerceAction((g, v: Parameters<typeof g.operations.recordAdvance>[0]) =>
    g.operations.recordAdvance(v),
  )
  const close = () => {
    setStaffId('')
    setAmount('')
    setReference('')
    setNotes('')
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    const value = parseMoney(amount)
    if (!staffId) return setError('Elija la persona.')
    if (!value) return setError('Escriba el monto.')
    if (!branch.branch) return setError('Configure una sucursal.')
    const input = {
      staffId,
      branchId: branch.branch.id,
      amount: value,
      paymentMethodId: methodId,
      reference: reference.trim() || null,
      notes: notes.trim() || null,
    }
    action.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: () => {
          toast.success('Adelanto registrado')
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
      size="sm"
      title="Registrar adelanto"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={action.isPending} onClick={submit}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectField label="Persona" required value={staffId} onChange={(e) => setStaffId(e.target.value)}>
          <option value="">Elija…</option>
          {(staff.data ?? [])
            .filter((s) => s.isActive)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
        </SelectField>
        <MoneyField label="Monto" required value={amount} onChange={setAmount} />
        <PaymentMethodFields
          methods={methods}
          methodId={methodId}
          onMethod={setMethodId}
          reference={reference}
          onReference={setReference}
        />
        <InputField label="Nota" value={notes} onChange={(e) => setNotes(e.target.value)} />
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
