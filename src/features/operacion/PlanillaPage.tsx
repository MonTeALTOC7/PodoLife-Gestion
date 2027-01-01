import { useAuth } from '@/auth/AuthContext'
import { Ban, Banknote, Calculator, HandCoins, Plus, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PrintDocument } from '@/components/print/PrintDocument'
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
  usePayrollLinesCommissions,
  usePayrollPreview,
  usePayrollRuns,
  useSettings,
  useStaff,
} from '@/data/queries'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import { useRequestId } from '@/lib/request-id'
import { getModule } from '@/navigation/modules'
import { PAY_MODE_LABEL } from '@/types/domain'
import type { Advance, PayrollLine, PayrollLineCommission, PayrollRun } from '@/types/operations'
import { mondayOf, parseMoney, payrollNet, payrollPeriods, round2, weekPeriod } from './money'
import { attendanceSummary } from './attendance'
import { AttendanceSection } from './AttendanceSection'
import { CashHint } from './CashAvailability'
import { cashShortage, useCashAvailable } from './cash-funds'
import { useActiveMethods, useBranchChoice } from './hooks'
import { MoneyField, PaymentMethodFields, VoidDialog } from './shared'

const day = (k: string) => formatDateKey(k, { day: 'numeric', month: 'short', year: 'numeric' })

/** Planilla: cálculo por período desde el salario base y las comisiones, adelantos y comprobantes. */
export function PlanillaPage() {
  const module = getModule('planilla')
  const [tab, setTab] = useState<'planillas' | 'asistencia' | 'adelantos'>('planillas')
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={module.label}
        description="Salario, comisiones y adelantos del período, con comprobante para cada persona."
        actions={
          <SegmentedControl
            label="Sección"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'planillas', label: 'Planillas' },
              { value: 'asistencia', label: 'Asistencia' },
              { value: 'adelantos', label: 'Adelantos' },
            ]}
          />
        }
      />
      {tab === 'planillas' && <RunsSection />}
      {tab === 'asistencia' && <AttendanceSection />}
      {tab === 'adelantos' && <AdvancesSection />}
    </div>
  )
}

// ─── Planillas ───────────────────────────────────────────────────────────────

function RunsSection() {
  const runs = usePayrollRuns()
  const canWrite = useAuth().can('payroll.write')
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const run = (runs.data ?? []).find((r) => r.id === viewing) ?? null
  return (
    <Card>
      {canWrite && (
        <div className="flex justify-end border-b border-line p-4">
          <Button variant="accent" icon={<Calculator className="size-4" />} onClick={() => setCreating(true)}>
            Calcular planilla
          </Button>
        </div>
      )}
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
  bonus: string
  bonusNote: string
  inss: string
  ir: string
  other: string
  otherNote: string
  advance: string
  loan: string
  loanNote: string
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
  // La clínica paga por quincena: se propone la quincena en curso.
  const [preset, setPreset] = useState<'semana' | 'q1' | 'q2' | 'mes' | 'libre'>(
    Number(today.slice(8, 10)) <= 15 ? 'q1' : 'q2',
  )
  const [weekStart, setWeekStart] = useState(mondayOf(today))
  const [custom, setCustom] = useState({ start: today.slice(0, 8) + '01', end: today })
  const period =
    preset === 'semana'
      ? weekPeriod(weekStart)
      : preset === 'libre'
        ? { ...custom, label: 'Personalizado' }
        : payrollPeriods(month)[preset]
  const frequency = (
    { semana: 'semanal', q1: 'quincenal', q2: 'quincenal', mes: 'mensual', libre: 'personalizado' } as const
  )[preset]
  const validPeriod = period.end >= period.start
  const preview = usePayrollPreview(open && validPeriod ? { periodStart: period.start, periodEnd: period.end } : null)
  const [edits, setEdits] = useState<Record<string, Partial<EditRow>>>({})
  const [error, setError] = useState<string | null>(null)
  // Los ajustes pertenecen a un período: al cambiarlo se vuelve a partir de lo calculado.
  const periodKey = `${period.start}|${period.end}`
  const [editedPeriod, setEditedPeriod] = useState(periodKey)
  if (editedPeriod !== periodKey) {
    setEditedPeriod(periodKey)
    setEdits({})
    setError(null)
  }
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
          bonus: '',
          bonusNote: '',
          inss: '',
          ir: '',
          other: '',
          otherNote: '',
          advance: p.advancesPending,
          loan: '',
          loanNote: '',
          include: !p.alreadyPaid && (p.monthlyBaseSalary !== null || p.payMode === 'solo_comision'),
          ...edits[p.staffId],
        }
        const calc =
          (p.monthlyBaseSalary !== null || p.payMode === 'solo_comision') && p.salaryDayDivisor
            ? payrollNet({
                monthlyBaseSalary: Number(p.monthlyBaseSalary ?? 0),
                salaryDayDivisor: p.salaryDayDivisor,
                days: Number(e.days) || 0,
                commissions: Number(p.commissions),
                extras: parseMoney(e.extras) ?? 0,
                bonus: parseMoney(e.bonus) ?? 0,
                advanceDeduction: parseMoney(e.advance) ?? 0,
                otherDeductions: parseMoney(e.other) ?? 0,
                inss: parseMoney(e.inss) ?? 0,
                ir: parseMoney(e.ir) ?? 0,
                loan: parseMoney(e.loan) ?? 0,
                payMode: p.payMode,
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
    const noLoanNote = included.find((r) => (parseMoney(r.e.loan) ?? 0) > 0 && !r.e.loanNote.trim())
    if (noLoanNote) return setError(`Escriba el concepto del préstamo de ${noLoanNote.p.staffName}.`)
    const input = {
      periodStart: period.start,
      periodEnd: period.end,
      frequency,
      lines: included.map(({ p, e }) => ({
        staffId: p.staffId,
        days: Number(e.days) || 0,
        extras: parseMoney(e.extras) ?? 0,
        extrasNote: e.extrasNote.trim() || null,
        bonus: parseMoney(e.bonus) ?? 0,
        bonusNote: e.bonusNote.trim() || null,
        inss: parseMoney(e.inss) ?? 0,
        ir: parseMoney(e.ir) ?? 0,
        otherDeductions: parseMoney(e.other) ?? 0,
        otherDeductionsNote: e.otherNote.trim() || null,
        advanceDeduction: parseMoney(e.advance) ?? 0,
        loan: parseMoney(e.loan) ?? 0,
        loanNote: e.loanNote.trim() || null,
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
          <SegmentedControl
            label="Período"
            value={preset}
            onChange={setPreset}
            options={[
              { value: 'semana', label: 'Semana' },
              { value: 'q1', label: '1.ª quincena' },
              { value: 'q2', label: '2.ª quincena' },
              { value: 'mes', label: 'Mes' },
              { value: 'libre', label: 'Otro' },
            ]}
          />
          {(preset === 'mes' || preset === 'q1' || preset === 'q2') && (
            <InputField
              label="Mes"
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          )}
          {preset === 'semana' && (
            <InputField
              label="Inicio de la semana"
              type="date"
              value={weekStart}
              onChange={(e) => e.target.value && setWeekStart(e.target.value)}
            />
          )}
          {preset === 'libre' && (
            <>
              <InputField
                label="Desde"
                type="date"
                value={custom.start}
                onChange={(e) => e.target.value && setCustom((c) => ({ ...c, start: e.target.value }))}
              />
              <InputField
                label="Hasta"
                type="date"
                value={custom.end}
                onChange={(e) => e.target.value && setCustom((c) => ({ ...c, end: e.target.value }))}
              />
            </>
          )}
          <p className="text-sm text-ink-600">
            {day(period.start)} – {day(period.end)}
          </p>
        </div>
        {!validPeriod && <Alert tone="warning">La fecha final debe ser igual o posterior a la inicial.</Alert>}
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
                  <p className="mt-1 text-xs text-ink-500">{attendanceSummary(p.attendance)}</p>
                  {calc && e.include && !p.alreadyPaid && (
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {p.payMode === 'solo_comision' ? (
                        <div className="text-sm">
                          <p className="text-ink-500">Salario ordinario</p>
                          <p className="tabular-nums">Solo comisiones</p>
                        </div>
                      ) : (
                        <InputField
                          label={`Días remunerados (de ${p.salaryDayDivisor})`}
                          inputMode="decimal"
                          value={e.days}
                          onChange={(ev) => set(p.staffId, { days: ev.target.value })}
                          hint={`Ordinario ${formatCurrency(calc.ordinary)}`}
                        />
                      )}
                      <div className="text-sm">
                        <p className="text-ink-500">Comisiones</p>
                        <p className="font-medium tabular-nums">{formatCurrency(p.commissions)}</p>
                        {p.payMode === 'fijo' ? (
                          <p className="text-xs text-ink-500">Salario fijo: no comisiona</p>
                        ) : (
                          <p className="text-xs text-ink-500">
                            Servicios {formatCurrency(p.commissionsServices)} · Productos{' '}
                            {formatCurrency(p.commissionsProducts)}
                            {Number(p.commissionsPrior) !== 0 && (
                              <> · Anteriores {formatCurrency(p.commissionsPrior)}</>
                            )}
                          </p>
                        )}
                      </div>
                      <MoneyField
                        label="Horas extras"
                        value={e.extras}
                        onChange={(v) => set(p.staffId, { extras: v })}
                      />
                      <MoneyField label="Bono" value={e.bonus} onChange={(v) => set(p.staffId, { bonus: v })} />
                      <MoneyField
                        label="Descontar adelantos"
                        value={e.advance}
                        onChange={(v) => set(p.staffId, { advance: v })}
                        hint={`Pendiente ${formatCurrency(p.advancesPending)}`}
                      />
                      <MoneyField
                        label="Cuota de préstamo"
                        value={e.loan}
                        onChange={(v) => set(p.staffId, { loan: v })}
                      />
                      <MoneyField label="INSS" value={e.inss} onChange={(v) => set(p.staffId, { inss: v })} />
                      <MoneyField label="IR" value={e.ir} onChange={(v) => set(p.staffId, { ir: v })} />
                      <MoneyField
                        label="Otras deducciones"
                        value={e.other}
                        onChange={(v) => set(p.staffId, { other: v })}
                      />
                      {(parseMoney(e.extras) ?? 0) > 0 && (
                        <InputField
                          label="Concepto de las horas extras"
                          value={e.extrasNote}
                          onChange={(ev) => set(p.staffId, { extrasNote: ev.target.value })}
                        />
                      )}
                      {(parseMoney(e.bonus) ?? 0) > 0 && (
                        <InputField
                          label="Concepto del bono"
                          value={e.bonusNote}
                          onChange={(ev) => set(p.staffId, { bonusNote: ev.target.value })}
                        />
                      )}
                      {(parseMoney(e.loan) ?? 0) > 0 && (
                        <InputField
                          label="Concepto del préstamo"
                          value={e.loanNote}
                          onChange={(ev) => set(p.staffId, { loanNote: ev.target.value })}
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
                INSS e IR no se calculan: escriba el importe confirmado por quien lleva la planilla, o déjelos en
                blanco. Las comisiones salen de las ventas registradas; las de períodos anteriores aún sin liquidar se
                muestran aparte.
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
  const canWrite = useAuth().can('payroll.write')
  useSettings() // Datos de la clínica listos para el encabezado de los comprobantes.
  const [paying, setPaying] = useState<PayrollLine | null>(null)
  const [voiding, setVoiding] = useState(false)
  const voidRun = useCommerceAction((g, v: { id: string; reason: string }) => g.operations.voidPayroll(v.id, v.reason))
  const hasPayments = run?.lines.some((l) => Number(l.paid) > 0) ?? false
  // Detalle de ventas comisionadas: se carga al abrir para que la impresión salga completa.
  const detail = usePayrollLinesCommissions(run?.lines.map((l) => l.id) ?? [])
  const printAll = () =>
    run &&
    print(
      <div className="flex flex-col gap-10 print:gap-0">
        {run.lines.map((l) => (
          <PaySlip key={l.id} line={l} run={run} commissions={detail.byLine[l.id]} />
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
            {canWrite && run.status === 'aprobada' && !hasPayments && (
              <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setVoiding(true)}>
                Anular
              </Button>
            )}
            <Button icon={<Printer className="size-4" />} onClick={printAll} loading={detail.isLoading}>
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
                    print(
                      <PaySlip line={l} run={run} commissions={detail.byLine[l.id]} />,
                      `Comprobante ${l.slipNumber}`,
                    )
                  }
                >
                  <Printer className="size-4" />
                </IconButton>
                {canWrite && run.status === 'aprobada' && Number(l.paid) < Number(l.netAmount) && (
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
  const [typed, setAmount] = useState<string | null>(null)
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const methodId = methodChoice || methods[0]?.id || ''
  const method = methods.find((m) => m.id === methodId)
  const pending = line ? round2(Number(line.netAmount) - Number(line.paid)) : 0
  const available = useCashAvailable(branch.branch?.id)
  // El monto siempre está a la vista: empieza en el total pendiente y se puede reducir.
  const amount = typed ?? (pending ? pending.toFixed(2) : '')
  const value = parseMoney(amount)
  const excess = value !== null && value > pending
  const shortage = cashShortage(method, value, available)
  const action = useCommerceAction((g, v: Parameters<typeof g.operations.payPayroll>[0]) => g.operations.payPayroll(v))
  const close = () => {
    setAmount(null)
    setReference('')
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    if (!line || !branch.branch) return
    if (!value) return setError('Escriba el monto.')
    if (excess) return setError(`El pendiente es ${formatCurrency(pending)}.`)
    if (shortage) return setError(shortage)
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
          toast.success(value === pending ? 'Pago total registrado' : 'Pago parcial registrado', line.staffName)
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  const figure = (label: string, v: number, strong = false) => (
    <div className={`rounded-lg border px-3 py-2 ${strong ? 'border-teal-300 bg-teal-50' : 'border-line'}`}>
      <p className="text-xs text-ink-500">{label}</p>
      <p className="font-semibold tabular-nums">{formatCurrency(v)}</p>
    </div>
  )
  return (
    <Dialog
      open={line !== null}
      onClose={close}
      size="sm"
      title={`Pagar a ${line?.staffName ?? ''}`}
      description="Pago total o parcial. Lo que no se pague queda pendiente."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={action.isPending} disabled={excess || !!shortage} onClick={submit}>
            Registrar pago
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2">
          {figure('Saldo adeudado', pending, true)}
          {figure('Quedará pendiente', value === null || excess ? pending : round2(pending - value))}
        </div>
        <div className="flex items-end gap-2">
          <MoneyField label="Monto a pagar" required value={amount} onChange={setAmount} autoFocus className="flex-1" />
          <Button variant="secondary" onClick={() => setAmount(null)}>
            Pago total
          </Button>
        </div>
        {excess && <p className="text-sm font-medium text-rose-700">El pago no puede superar el saldo adeudado.</p>}
        <PaymentMethodFields
          methods={methods}
          methodId={methodId}
          onMethod={setMethodId}
          reference={reference}
          onReference={setReference}
          label="Origen del dinero"
        />
        <CashHint method={method} amount={value} available={available} />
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
  commissions,
}: {
  line: PayrollLine
  run: PayrollRun
  /** Ventas que originaron las comisiones (si se cargaron). */
  commissions?: PayrollLineCommission[]
}) {
  const row = (label: string, value: string, note?: string | null) => (
    <tr className="border-b border-ink-200">
      <td className="py-1">
        {label}
        {note && <span className="block text-xs text-ink-500">{note}</span>}
      </td>
      <td className="num py-1 text-right tabular-nums">{formatCurrency(value)}</td>
    </tr>
  )
  const subtotal = (label: string, value: string) => (
    <tr className="border-t-2 border-ink-900 font-semibold">
      <td className="py-1">{label}</td>
      <td className="num py-1 text-right tabular-nums">{formatCurrency(value)}</td>
    </tr>
  )
  const group = (label: string) => (
    <tr>
      <th
        colSpan={2}
        className="pt-3 pb-1 text-left text-[0.6875rem] font-semibold tracking-wide text-teal-800 uppercase"
      >
        {label}
      </th>
    </tr>
  )
  return (
    <PrintDocument
      variant="slip"
      className="mx-auto max-w-2xl"
      title="Comprobante de pago salarial"
      number={line.slipNumber}
      period={`${day(line.periodStart)} – ${day(line.periodEnd)}`}
      meta={[
        { label: 'Colaborador', value: line.staffName },
        { label: 'Cargo', value: line.roleTitle || '—' },
        { label: 'Días remunerados', value: Number(line.days) },
        { label: 'Salario mensual', value: formatCurrency(line.monthlyBaseSalary) },
        { label: 'Modalidad', value: line.payMode ? PAY_MODE_LABEL[line.payMode] : '—' },
        { label: 'Planilla', value: run.number },
      ]}
      status={run.status === 'anulada' ? `ANULADO — ${run.voidReason}` : undefined}
    >
      <table className="w-full text-sm">
        <tbody>
          {group('Ingresos')}
          {row('Salario ordinario', line.ordinaryAmount)}
          {row('Comisiones por servicios', line.commissionsServices)}
          {row('Comisiones por productos', line.commissionsProducts)}
          {Number(line.commissionsPrior) !== 0 &&
            row('Comisiones de períodos anteriores', line.commissionsPrior, 'Ventas previas aún no liquidadas')}
          {row('Horas extras', line.extrasAmount, line.extrasNote)}
          {row('Bonos', line.bonusAmount, line.bonusNote)}
          {subtotal('Total devengado', line.grossAmount)}
          {group('Deducciones')}
          {row('Adelantos', line.advancesAmount)}
          {Number(line.loanAmount) !== 0 && row('Préstamo', line.loanAmount, line.loanNote)}
          {row('INSS', line.inssAmount ?? '0')}
          {row('IR', line.irAmount ?? '0')}
          {row('Otras deducciones', line.otherDeductions, line.otherDeductionsNote)}
          {subtotal('Total deducciones', line.deductionsAmount)}
        </tbody>
      </table>
      <p className="flex items-baseline justify-between rounded-md border-2 border-teal-700 px-3 py-2 font-display text-base font-bold">
        <span>Neto a recibir</span>
        <span className="tabular-nums">{formatCurrency(line.netAmount)}</span>
      </p>
      {commissions && commissions.length > 0 && (
        <section className="break-inside-avoid">
          <h3 className="pb-1 text-[0.6875rem] font-semibold tracking-wide text-teal-800 uppercase">
            Detalle de comisiones
          </h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-ink-300 text-left text-ink-600">
                <th className="py-0.5 font-medium">Fecha</th>
                <th className="py-0.5 font-medium">Venta</th>
                <th className="py-0.5 font-medium">Concepto</th>
                <th className="num py-0.5 text-right font-medium">Base</th>
                <th className="num py-0.5 text-right font-medium">%</th>
                <th className="num py-0.5 text-right font-medium">Comisión</th>
              </tr>
            </thead>
            <tbody>
              {commissions.map((c) => (
                <tr key={c.id} className="border-b border-ink-100">
                  <td className="py-0.5 whitespace-nowrap">
                    {formatDateKey(c.businessDate, { day: 'numeric', month: 'short' })}
                  </td>
                  <td className="py-0.5 whitespace-nowrap">{c.saleNumber}</td>
                  <td className="py-0.5">
                    {c.description ?? (c.appliesTo === 'producto' ? 'Producto' : 'Servicio')}
                    {c.entryType === 'reversa' && ' (anulada)'}
                    {c.priorPeriod && ' · período anterior'}
                  </td>
                  <td className="num py-0.5 text-right tabular-nums">{formatCurrency(c.baseAmount)}</td>
                  <td className="num py-0.5 text-right tabular-nums">{round2(Number(c.rate) * 100)}%</td>
                  <td className="num py-0.5 text-right tabular-nums">{formatCurrency(c.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {line.attendance && Object.keys(line.attendance).length > 1 && (
        <p className="text-xs text-ink-700">Asistencia: {attendanceSummary(line.attendance)}</p>
      )}
      <section className="break-inside-avoid text-xs text-ink-700">
        {line.payments.length > 0 && (
          <ul>
            {line.payments.map((p) => (
              <li key={p.id}>
                Pagado {formatCurrency(p.amount)} · {p.paymentMethodName} · {day(p.paidOn)}
                {p.reference ? ` · Ref. ${p.reference}` : ''}
              </li>
            ))}
          </ul>
        )}
        {run.status !== 'anulada' && (
          <p className="mt-1 font-semibold text-ink-900">
            Total pagado {formatCurrency(line.paid)} · Saldo pendiente{' '}
            {formatCurrency(Math.max(0, round2(Number(line.netAmount) - Number(line.paid))))}
          </p>
        )}
      </section>
      <div className="mt-12 grid grid-cols-2 gap-10 text-center text-xs text-ink-700">
        <p className="border-t border-ink-500 pt-1">Entregado por</p>
        <p className="border-t border-ink-500 pt-1">Recibí conforme: {line.staffName}</p>
      </div>
    </PrintDocument>
  )
}

// ─── Adelantos ───────────────────────────────────────────────────────────────

function AdvancesSection() {
  const advances = useAdvances()
  const canWrite = useAuth().can('payroll.write')
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState<Advance | null>(null)
  const voidAdvance = useCommerceAction((g, v: { id: string; reason: string }) =>
    g.operations.voidAdvance(v.id, v.reason),
  )
  return (
    <Card>
      {canWrite && (
        <div className="flex justify-end border-b border-line p-4">
          <Button variant="accent" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
            Registrar adelanto
          </Button>
        </div>
      )}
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
                canWrite &&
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
  const method = methods.find((m) => m.id === methodId)
  const available = useCashAvailable(branch.branch?.id)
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
    const shortage = cashShortage(method, value, available)
    if (shortage) return setError(shortage)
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
        <CashHint method={method} amount={parseMoney(amount)} available={available} />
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
