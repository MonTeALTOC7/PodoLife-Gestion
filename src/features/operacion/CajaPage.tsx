import { ArrowDownLeft, Eye, ArrowUpRight, Calculator, Lock, Printer, ShieldCheck, Unlock, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthContext'
import { Alert } from '@/components/ui/Alert'
import { DocumentKpis, PrintDocument } from '@/components/print/PrintDocument'
import { usePrint } from '@/components/print/print-context'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { InputField, SelectField, TextareaField } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import {
  useCashAlerts,
  useCashDetail,
  useCashSessions,
  useCashSummary,
  useCommerceAction,
  useSettings,
} from '@/data/queries'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { useRequestId } from '@/lib/request-id'
import { getModule } from '@/navigation/modules'
import type {
  CashCountAttempt,
  CashCountResult,
  CashMovementCategory,
  CashFlowSource,
  CashSession,
  CashSessionDetail,
  CashSummary,
  Denomination,
} from '@/types/operations'
import type { PaymentMethod } from '@/types/domain'
import { parseMoney, round2 } from './money'
import { CashHint } from './CashAvailability'
import { cashShortage } from './cash-funds'
import { PendingBalances } from './PendingBalances'
import { useBranchChoice } from './hooks'
import { BranchSelect, MoneyField } from './shared'
import { useSite } from '@/features/site'

const SOURCE_LABEL: Record<CashFlowSource, string> = {
  venta: 'Ventas',
  anulacion_venta: 'Ventas anuladas',
  gasto: 'Gastos',
  anulacion_gasto: 'Gastos anulados',
  pago_compra: 'Pagos a proveedores',
  reversa_compra: 'Compras anuladas',
  ingreso_manual: 'Ingresos manuales (aportes, traslados, otros)',
  egreso_manual: 'Retiros manuales (propietario, traslados, otros)',
  adelanto: 'Adelantos',
  anulacion_adelanto: 'Adelantos anulados',
  pago_planilla: 'Pagos de planilla',
}

const MOVEMENT_CATEGORIES: Record<
  'ingreso' | 'egreso',
  { value: CashMovementCategory; label: string; owner?: boolean }[]
> = {
  ingreso: [
    { value: 'aporte_propietario', label: 'Aporte del propietario', owner: true },
    { value: 'traslado_entrada', label: 'Traslado desde banco u otra caja' },
    { value: 'otro_ingreso', label: 'Otro ingreso que no es venta' },
  ],
  egreso: [
    { value: 'retiro_propietario', label: 'Retiro del propietario', owner: true },
    { value: 'traslado_salida', label: 'Depósito al banco u otra caja' },
    { value: 'otro_egreso', label: 'Otra salida que no es gasto' },
  ],
}

const KIND_LABEL: Record<string, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
}

/** Caja: apertura con fondo, movimientos y cierre con arqueo del efectivo. */
export function CajaPage() {
  const module = getModule('caja')
  const sessions = useCashSessions()
  const branch = useBranchChoice()
  const { multiBranch } = useSite()
  const [opening, setOpening] = useState(false)
  const [detail, setDetail] = useState<CashSession | null>(null)
  const { can } = useAuth()
  const [reviewId, setReviewId] = useState<string | null>(null)
  const open = (sessions.data ?? []).find((s) => s.status === 'abierta' && s.branchId === branch.branch?.id) ?? null

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={module.label}
        description="Abra la caja con el fondo inicial y ciérrela contando el dinero. El efectivo esperado se calcula solo."
        actions={<BranchSelect value={branch} />}
      />
      {can('cash.authorize') && <CashAlertsBanner onReview={setReviewId} />}
      {can('finance.read') && <PendingBalances />}
      {open ? (
        <OpenSession session={open} reviewRequest={reviewId} onReviewHandled={() => setReviewId(null)} />
      ) : (
        <Card className="p-6">
          <EmptyState
            compact
            icon={<Wallet className="size-5" />}
            title="La caja está cerrada"
            description="Los movimientos de efectivo (cobros en efectivo, gastos, pagos a proveedores, ingresos y retiros) requieren una caja abierta. Abra la caja con el fondo inicial para registrarlos."
            actions={
              can('cash.operate') ? (
                <Button variant="accent" icon={<Unlock className="size-4" />} onClick={() => setOpening(true)}>
                  Abrir caja
                </Button>
              ) : (
                <p className="text-sm text-ink-500">Su perfil no puede abrir la caja.</p>
              )
            }
          />
        </Card>
      )}
      <Card>
        <h2 className="border-b border-line px-5 py-3 font-display text-base font-semibold">Cierres anteriores</h2>
        <QueryState query={sessions}>
          {(rows) => {
            const closed = rows.filter((s) => s.status === 'cerrada')
            return closed.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-500">Aún no hay cajas cerradas.</p>
            ) : (
              <DataTable<CashSession>
                rows={closed}
                caption="Cajas cerradas"
                getRowKey={(r) => r.id}
                actions={(r) => (
                  <IconButton label={`Ver arqueo ${r.number}`} onClick={() => setDetail(r)}>
                    <Eye className="size-4" />
                  </IconButton>
                )}
                columns={[
                  {
                    key: 'n',
                    header: 'Caja',
                    primary: true,
                    cell: (r) => (
                      <span className="flex flex-col">
                        <span className="font-medium">{r.number}</span>
                        {multiBranch && <span className="text-xs text-ink-500">{r.branchName}</span>}
                      </span>
                    ),
                  },
                  { key: 'o', header: 'Apertura', cell: (r) => formatDateTime(r.openedAt) },
                  { key: 'c', header: 'Cierre', cell: (r) => formatDateTime(r.closedAt) },
                  {
                    key: 'e',
                    header: 'Esperado',
                    className: 'text-right tabular-nums',
                    cell: (r) => formatCurrency(r.expectedCash),
                  },
                  {
                    key: 'd',
                    header: 'Diferencia',
                    className: 'text-right',
                    cell: (r) => (
                      <DifferenceBadge
                        value={r.difference}
                        expected={r.expectedCash}
                        exceptional={r.closeKind === 'excepcional'}
                      />
                    ),
                  },
                ]}
              />
            )
          }}
        </QueryState>
      </Card>
      <OpenDialog open={opening} onClose={() => setOpening(false)} branch={branch} />
      <ClosedDialog session={detail} onClose={() => setDetail(null)} />
    </div>
  )
}

/**
 * Cómo se llama una diferencia. Con un saldo calculado negativo se registró salir más dinero del que
 * había: es un problema de registros, no efectivo que sobra al contarlo.
 */
function differenceLabel(difference: number, expectedCash: number) {
  if (expectedCash < 0) return 'Inconsistencia'
  return difference < 0 ? 'Faltante' : 'Sobrante'
}

function DifferenceBadge({
  value,
  expected,
  exceptional,
}: {
  value: string | null
  expected?: string | null
  exceptional?: boolean
}) {
  const n = Number(value ?? 0)
  if (n === 0) return <Badge tone="success">Cuadra</Badge>
  const exp = Number(expected ?? 0)
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      <Badge tone={n < 0 || exp < 0 ? 'danger' : 'warning'}>
        {differenceLabel(n, exp)} {formatCurrency(Math.abs(n))}
      </Badge>
      {exceptional && <Badge tone="brand">Cierre excepcional</Badge>}
    </span>
  )
}

const ALERT_LABEL = { faltante: 'Faltante', sobrante: 'Sobrante', inconsistencia: 'Inconsistencia de registros' }

/** Alertas persistentes para quien autoriza: cajas con diferencia pendiente de resolver. */
export function CashAlertsBanner({ onReview }: { onReview?: (sessionId: string) => void }) {
  const { can } = useAuth()
  const alerts = useCashAlerts(can('cash.authorize'))
  const rows = alerts.data ?? []
  if (rows.length === 0) return null
  return (
    <Alert
      tone="danger"
      title={
        rows.length === 1
          ? 'Una caja tiene una diferencia pendiente'
          : `${rows.length} cajas tienen diferencias pendientes`
      }
    >
      <ul className="mt-1 flex flex-col gap-1.5">
        {rows.map((a) => (
          <li key={a.sessionId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <strong>{a.number}</strong> · {ALERT_LABEL[a.kind]}{' '}
              <strong className="tabular-nums">{formatCurrency(Math.abs(Number(a.amount)))}</strong>
              {a.detail ? <span className="text-ink-600"> · {a.detail}</span> : null}
            </span>
            {onReview && (
              <Button size="sm" variant="secondary" onClick={() => onReview(a.sessionId)}>
                Revisar
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Alert>
  )
}

function OpenSession({
  session,
  reviewRequest,
  onReviewHandled,
}: {
  session: CashSession
  reviewRequest: string | null
  onReviewHandled: () => void
}) {
  const { multiBranch } = useSite()
  const { can } = useAuth()
  const summary = useCashSummary(session.id)
  const [movement, setMovement] = useState<'ingreso' | 'egreso' | null>(null)
  const [closing, setClosing] = useState(false)
  const reviewing = reviewRequest === session.id
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <p className="flex items-center gap-2 font-display text-lg font-semibold">
            {session.number} <Badge tone="success">Abierta</Badge>
          </p>
          <p className="text-sm text-ink-500">
            {multiBranch && `${session.branchName} · `}Abierta desde {formatDateTime(session.openedAt)}
          </p>
        </div>
        {can('cash.operate') && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={<ArrowDownLeft className="size-4" />}
              onClick={() => setMovement('ingreso')}
            >
              Ingreso
            </Button>
            <Button
              variant="secondary"
              icon={<ArrowUpRight className="size-4" />}
              onClick={() => setMovement('egreso')}
            >
              Retiro
            </Button>
            <Button variant="accent" icon={<Calculator className="size-4" />} onClick={() => setClosing(true)}>
              Arqueo y cierre
            </Button>
          </div>
        )}
      </div>
      <QueryState query={summary}>{(s) => <SummaryView summary={s} />}</QueryState>
      <MovementDialog
        sessionId={session.id}
        kind={movement}
        available={summary.data ? Number(summary.data.expectedCash) : null}
        onClose={() => setMovement(null)}
      />
      {summary.data && (
        <CloseDialog
          open={closing || reviewing}
          session={session}
          summary={summary.data}
          onClose={() => {
            setClosing(false)
            onReviewHandled()
          }}
        />
      )}
    </Card>
  )
}

/** `printed`: en papel las dos tablas van una debajo de la otra; lado a lado no caben sus columnas. */
function SummaryView({ summary }: { summary: CashSummary }) {
  const tiles = [
    { label: 'Fondo inicial', value: summary.openingCash },
    { label: 'Ingresos en efectivo', value: summary.cashIn },
    { label: 'Egresos en efectivo', value: summary.cashOut },
    { label: 'Efectivo disponible (esperado)', value: summary.expectedCash, strong: true },
  ]
  const expected = Number(summary.expectedCash)
  return (
    <div className="flex flex-col gap-4 p-5">
      {expected < 0 && (
        <Alert tone="danger" title={`Inconsistencia financiera: el saldo calculado es ${formatCurrency(expected)}`}>
          Hay salidas registradas por más dinero del que había en la caja. No es un sobrante: revise los movimientos. Si
          entró dinero que no se anotó, regístrelo como ingreso indicando su origen real.
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div
            key={t.label}
            className={`rounded-xl border p-3 ${t.strong ? 'border-teal-300 bg-teal-50' : 'border-line'}`}
          >
            <p className="text-xs text-ink-500">{t.label}</p>
            <p className="font-display text-xl font-semibold tabular-nums">{formatCurrency(t.value)}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <SummaryTables summary={summary} />
      </div>
    </div>
  )
}

function SummaryTables({ summary }: { summary: CashSummary }) {
  return (
    <>
      <SimpleTable
        title="Efectivo, tarjeta y transferencia"
        rows={(summary.byKind ?? []).map((m) => [
          KIND_LABEL[m.kind] ?? m.kind,
          formatCurrency(m.in),
          formatCurrency(m.out),
          formatCurrency(m.net),
        ])}
        headers={['Tipo', 'Entra', 'Sale', 'Neto']}
      />
      <SimpleTable
        title="Por medio de pago"
        rows={summary.byMethod.map((m) => [
          m.method,
          formatCurrency(m.in),
          formatCurrency(m.out),
          formatCurrency(m.net),
        ])}
        headers={['Medio', 'Entra', 'Sale', 'Neto']}
      />
      <SimpleTable
        title="Por origen"
        rows={summary.bySource.map((s) => [
          SOURCE_LABEL[s.source] ?? s.source,
          String(s.count),
          formatCurrency(s.amount),
        ])}
        headers={['Origen', 'Cant.', 'Monto']}
      />
    </>
  )
}

function SimpleTable({ title, headers, rows }: { title: string; headers: string[]; rows: string[][] }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-ink-700">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">Sin movimientos.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b-2 border-ink-300 text-left text-xs tracking-wide text-ink-600 uppercase print:border-ink-900">
              {headers.map((h, i) => (
                <th key={h} className={`py-1 font-semibold ${i > 0 ? 'num text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]} className="border-b border-ink-100">
                {r.map((c, i) => (
                  <td key={i} className={`py-1 ${i > 0 ? 'num text-right tabular-nums' : ''}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function OpenDialog({
  open,
  onClose,
  branch,
}: {
  open: boolean
  onClose: () => void
  branch: ReturnType<typeof useBranchChoice>
}) {
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const action = useCommerceAction((g, v: { branchId: string; openingCash: number }) => g.operations.openCash(v))
  const close = () => {
    setAmount('')
    setError(null)
    onClose()
  }
  const submit = () => {
    const value = amount.trim() === '' ? 0 : parseMoney(amount)
    if (value === null) return setError('Escriba un monto válido.')
    if (!branch.branch) return setError('Configure una sucursal.')
    action.mutate(
      { branchId: branch.branch.id, openingCash: value },
      {
        onSuccess: () => {
          toast.success('Caja abierta')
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
      title={`Abrir caja${branch.branch ? ` · ${branch.branch.name}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={action.isPending} onClick={submit}>
            Abrir caja
          </Button>
        </>
      }
    >
      <MoneyField
        label="Fondo inicial en efectivo"
        value={amount}
        onChange={setAmount}
        autoFocus
        hint="El cambio con que empieza el día. Puede ser 0."
      />
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}
    </Dialog>
  )
}

function MovementDialog({
  sessionId,
  kind,
  available,
  onClose,
}: {
  sessionId: string
  kind: 'ingreso' | 'egreso' | null
  available: number | null
  onClose: () => void
}) {
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [categoryChoice, setCategory] = useState<CashMovementCategory | ''>('')
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const request = useRequestId()
  const { can } = useAuth()
  const categories = MOVEMENT_CATEGORIES[kind ?? 'ingreso'].filter((c) => !c.owner || can('cash.authorize'))
  const category = categories.some((c) => c.value === categoryChoice) ? categoryChoice : ''
  const drawer = { kind: 'efectivo' } as PaymentMethod
  const action = useCommerceAction((g, v: Parameters<typeof g.operations.cashMovement>[0]) =>
    g.operations.cashMovement(v),
  )
  const close = () => {
    setAmount('')
    setReason('')
    setCategory('')
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    const value = parseMoney(amount)
    if (!value || !kind) return setError('Escriba el monto.')
    if (!category) return setError(kind === 'ingreso' ? 'Elija de dónde viene el dinero.' : 'Elija a dónde va.')
    if (reason.trim().length < 3) return setError('Escriba el motivo.')
    const shortage = kind === 'egreso' ? cashShortage(drawer, value, available) : null
    if (shortage) return setError(shortage)
    const input = { sessionId, kind, amount: value, reason: reason.trim(), category }
    action.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: () => {
          toast.success(kind === 'ingreso' ? 'Ingreso registrado' : 'Retiro registrado')
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  return (
    <Dialog
      open={kind !== null}
      onClose={close}
      size="sm"
      title={kind === 'ingreso' ? 'Ingreso de efectivo' : 'Retiro de efectivo'}
      description={
        kind === 'ingreso'
          ? 'Dinero que entra a la caja sin ser una venta (ej. reposición de cambio).'
          : 'Dinero que sale de la caja sin ser un gasto (ej. depósito al banco).'
      }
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
        <MoneyField label="Monto" required value={amount} onChange={setAmount} autoFocus />
        <SelectField
          label={kind === 'ingreso' ? 'Origen del dinero' : 'Destino del dinero'}
          required
          value={category}
          onChange={(e) => setCategory(e.target.value as CashMovementCategory | '')}
        >
          <option value="">Elija…</option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectField>
        {kind === 'egreso' && <CashHint method={drawer} amount={parseMoney(amount)} available={available} />}
        <InputField label="Motivo" required value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

const DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.5]

/** Arqueo: conteo (con reconteo y justificación) y cierre. El backend decide; aquí se guía el flujo. */
function CloseDialog({
  open,
  session,
  summary,
  onClose,
}: {
  open: boolean
  session: CashSession
  summary: CashSummary
  onClose: () => void
}) {
  const { can } = useAuth()
  const detail = useCashDetail(open ? session.id : null)
  const attempts = detail.data?.attempts ?? []
  const last = attempts.at(-1) ?? null
  const authorizationMode = detail.data?.authorizationMode ?? null
  const soleAdmin = authorizationMode === 'unico_administrador'
  const noteMinimum = soleAdmin ? 30 : 10
  const [counted, setCounted] = useState('')
  const [byDenomination, setByDenomination] = useState(false)
  const [qty, setQty] = useState<Record<number, string>>({})
  const [justification, setJustification] = useState('')
  const [notes, setNotes] = useState('')
  const [authNote, setAuthNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const [soleAdminAck, setSoleAdminAck] = useState(false)
  const request = useRequestId()
  const count = useCommerceAction((g, v: Parameters<typeof g.operations.submitCashCount>[0]) =>
    g.operations.submitCashCount(v),
  )
  const closeAction = useCommerceAction((g, v: { sessionId: string; notes: string | null }) =>
    g.operations.closeCash(v),
  )
  const authorize = useCommerceAction((g, v: { sessionId: string; note: string; singleAdmin: boolean }) =>
    g.operations.authorizeCashException(v),
  )
  const expected = Number(summary.expectedCash)
  const denominations: Denomination[] = DENOMINATIONS.map((value) => ({
    value,
    qty: Number.parseInt(qty[value] ?? '', 10) || 0,
  })).filter((d) => d.qty > 0)
  const denominationTotal = round2(denominations.reduce((a, d) => a + d.value * d.qty, 0))
  const value = byDenomination ? denominationTotal : counted.trim() === '0' ? 0 : parseMoney(counted)
  const diff = value === null ? null : round2(value - expected)
  const needsRecount = last !== null && Number(last.difference) !== 0
  const upToDate = last !== null && last.expectedCash === summary.expectedCash
  const matches = last !== null && Number(last.difference) === 0 && upToDate
  const pending = needsRecount && last!.attemptNo >= 2 && (last!.justification ?? '').length >= 10 && upToDate
  const isRecount = attempts.length >= 1 && !matches

  const close = () => {
    setCounted('')
    setQty({})
    setByDenomination(false)
    setJustification('')
    setNotes('')
    setAuthNote('')
    setSoleAdminAck(false)
    setError(null)
    request.reset()
    onClose()
  }
  const submitCount = () => {
    setError(null)
    if (value === null) return setError('Escriba el efectivo contado.')
    const input = {
      sessionId: session.id,
      countedCash: value,
      denominations: byDenomination ? denominations : null,
      justification: isRecount ? justification.trim() || null : null,
    }
    if (isRecount && diff !== 0 && justification.trim().length < 10) {
      return setError('La diferencia persiste: escriba la justificación (mínimo 10 caracteres).')
    }
    count.mutate(
      { ...input, requestId: request.idFor({ ...input, n: attempts.length }) },
      {
        onSuccess: (r: CashCountResult) => {
          setCounted('')
          setQty({})
          setJustification('')
          request.reset()
          if (r.status === 'cuadra') toast.success('El efectivo cuadra', 'Ya puede cerrar la caja.')
          else if (r.status === 'reconteo_requerido')
            toast.error('Hay una diferencia', 'Cuente de nuevo para confirmarla.')
          else toast.error('La diferencia persiste', 'Queda pendiente de autorización de un administrador.')
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  const submitClose = () => {
    setError(null)
    closeAction.mutate(
      { sessionId: session.id, notes: notes.trim() || null },
      {
        onSuccess: () => {
          toast.success('Caja cerrada', 'El efectivo cuadra.')
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  const submitAuthorize = () => {
    setError(null)
    if (authNote.trim().length < noteMinimum)
      return setError(`Escriba el motivo de la autorización (mínimo ${noteMinimum} caracteres).`)
    if (soleAdmin && !soleAdminAck) return setError('Confirme el procedimiento excepcional de único administrador.')
    authorize.mutate(
      { sessionId: session.id, note: authNote.trim(), singleAdmin: soleAdmin },
      {
        onSuccess: () => {
          toast.success(
            'Cierre excepcional autorizado',
            `Diferencia registrada: ${formatCurrency(last?.difference ?? 0)}`,
          )
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }

  return (
    <Dialog open={open} onClose={close} size="lg" title={`Arqueo y cierre · ${session.number}`}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure label="Fondo inicial" value={summary.openingCash} />
          <Figure label="Ingresos" value={summary.cashIn} />
          <Figure label="Egresos" value={summary.cashOut} />
          <Figure label="Efectivo esperado" value={summary.expectedCash} strong />
        </div>

        {attempts.length > 0 && <AttemptsList attempts={attempts} />}

        {matches && (
          <>
            <Alert tone="success" title="El efectivo cuadra">
              Último conteo: {formatCurrency(last!.countedCash)}. Puede cerrar la caja.
            </Alert>
            {can('cash.operate') && (
              <TextareaField
                label="Observaciones (opcional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
            {can('cash.operate') && (
              <Button
                variant="accent"
                icon={<Lock className="size-4" />}
                loading={closeAction.isPending}
                onClick={submitClose}
              >
                Cerrar caja
              </Button>
            )}
          </>
        )}

        {last !== null && !upToDate && (
          <Alert tone="warning" title="Hubo movimientos después del último conteo">
            Cuente de nuevo: el efectivo esperado cambió a {formatCurrency(summary.expectedCash)}.
          </Alert>
        )}

        {pending && (
          <Alert
            tone="danger"
            title={`${differenceLabel(Number(last!.difference), expected)} de ${formatCurrency(Math.abs(Number(last!.difference)))}: la caja no se puede cerrar de forma normal`}
          >
            <p className="mt-1 text-sm">Justificación del responsable: «{last!.justification}»</p>
            <p className="mt-1 text-sm">
              {can('cash.authorize')
                ? 'Como administrador puede autorizar un cierre excepcional; la diferencia real queda registrada.'
                : 'Un administrador debe autorizar un cierre excepcional. La alerta ya quedó registrada.'}
            </p>
          </Alert>
        )}
        {pending && can('cash.authorize') && authorizationMode === 'requiere_otro' && (
          <Alert tone="warning" title="Debe autorizar otro administrador">
            Usted participó en el arqueo y hay más de un administrador activo. Debe revisar y autorizar, desde su propia
            cuenta, un administrador que no haya contado.
          </Alert>
        )}
        {pending && can('cash.authorize') && authorizationMode !== 'requiere_otro' && (
          <div className="flex flex-col gap-3 rounded-xl border border-line p-3">
            {soleAdmin && (
              <Alert tone="warning" title="Procedimiento excepcional: un solo administrador">
                Usted contó el efectivo y no hay otro administrador que autorice. El cierre quedará marcado como
                autorizado por quien contó, para revisión posterior.
              </Alert>
            )}
            <TextareaField
              label="Motivo de la autorización"
              required
              hint={`Mínimo ${noteMinimum} caracteres. Queda en la bitácora junto con su nombre y la fecha.`}
              value={authNote}
              onChange={(e) => setAuthNote(e.target.value)}
            />
            {soleAdmin && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={soleAdminAck}
                  onChange={(e) => setSoleAdminAck(e.target.checked)}
                />
                Confirmo que verifiqué la diferencia y que se revisará el arqueo impreso con el personal
              </label>
            )}
            <Button
              variant="accent"
              icon={<ShieldCheck className="size-4" />}
              loading={authorize.isPending}
              onClick={submitAuthorize}
            >
              Autorizar cierre excepcional
            </Button>
          </div>
        )}

        {!matches && !pending && can('cash.operate') && (
          <div className="flex flex-col gap-3 rounded-xl border border-line p-3">
            <p className="text-sm font-semibold">
              {isRecount ? `Reconteo (conteo ${attempts.length + 1})` : 'Conteo del efectivo'}
            </p>
            {needsRecount && (
              <Alert tone="warning" title={`Diferencia de ${formatCurrency(Number(last!.difference))}`}>
                Cuente el efectivo de nuevo. Si la diferencia persiste, escriba la justificación.
              </Alert>
            )}
            {byDenomination ? (
              <DenominationCounter qty={qty} onChange={setQty} total={denominationTotal} />
            ) : (
              <MoneyField label="Efectivo contado" required value={counted} onChange={setCounted} autoFocus />
            )}
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <input
                type="checkbox"
                checked={byDenomination}
                onChange={(e) => setByDenomination(e.target.checked)}
                className="size-4 accent-teal-700"
              />
              Contar por denominaciones (opcional)
            </label>
            {diff !== null && (
              <p className="text-sm">
                Diferencia con lo esperado: <DifferenceBadge value={String(diff)} expected={summary.expectedCash} />
              </p>
            )}
            {isRecount && diff !== null && diff !== 0 && (
              <TextareaField
                label="Justificación de la diferencia"
                required
                hint="Mínimo 10 caracteres. Explique qué pudo pasar."
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
              />
            )}
            <Button icon={<Calculator className="size-4" />} loading={count.isPending} onClick={submitCount}>
              {isRecount ? 'Registrar reconteo' : 'Registrar conteo'}
            </Button>
          </div>
        )}

        {!can('cash.operate') && !pending && (
          <p className="text-sm text-ink-500">Su perfil puede consultar el arqueo, pero no registrarlo.</p>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Figure({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`min-w-0 rounded-xl border p-2.5 ${strong ? 'border-teal-300 bg-teal-50' : 'border-line'}`}>
      <p className="text-xs text-ink-500">{label}</p>
      <p className="font-display text-base font-semibold tabular-nums break-words">{formatCurrency(value)}</p>
    </div>
  )
}

function AttemptsList({ attempts }: { attempts: CashCountAttempt[] }) {
  return (
    <section aria-label="Conteos de la caja">
      <h3 className="mb-1 text-xs font-semibold tracking-wide text-ink-600 uppercase">Conteos registrados</h3>
      <ol className="divide-y divide-ink-100 border-y border-ink-200">
        {attempts.map((a) => (
          <li key={a.attemptNo} className="flex flex-col gap-0.5 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
              <span className="font-medium">
                Conteo {a.attemptNo}: <span className="tabular-nums">{formatCurrency(a.countedCash)}</span>
              </span>
              <DifferenceBadge value={a.difference} expected={a.expectedCash} />
            </div>
            <p className="text-xs text-ink-600">
              {a.countedBy ?? '—'} · {formatDateTime(a.countedAt)}
            </p>
            {a.justification && <p className="text-xs text-ink-800">Justificación: «{a.justification}»</p>}
          </li>
        ))}
      </ol>
    </section>
  )
}

function DenominationCounter({
  qty,
  onChange,
  total,
}: {
  qty: Record<number, string>
  onChange: (q: Record<number, string>) => void
  total: number
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {DENOMINATIONS.map((d) => (
          <label key={d} className="flex flex-col gap-1 text-xs font-medium text-ink-700">
            C$ {d.toLocaleString('es-NI', { minimumFractionDigits: d < 1 ? 2 : 0 })}
            <input
              inputMode="numeric"
              aria-label={`Cantidad de C$ ${d}`}
              className="h-10 rounded-lg border border-line bg-surface px-2 text-right text-sm tabular-nums"
              value={qty[d] ?? ''}
              onChange={(e) => onChange({ ...qty, [d]: e.target.value.replace(/\D/g, '') })}
            />
          </label>
        ))}
      </div>
      <p className="text-sm">
        Total contado: <strong className="tabular-nums">{formatCurrency(total)}</strong>
      </p>
    </div>
  )
}

function ClosedDialog({ session, onClose }: { session: CashSession | null; onClose: () => void }) {
  const { print } = usePrint()
  useSettings() // Datos de la clínica listos para el encabezado del documento.
  return (
    <Dialog
      open={session !== null}
      onClose={onClose}
      title={session ? `Caja ${session.number}` : 'Caja'}
      footer={
        session && (
          <Button
            icon={<Printer className="size-4" />}
            onClick={() => print(<CashReport session={session} />, `Arqueo ${session.number}`)}
          >
            Imprimir arqueo
          </Button>
        )
      }
    >
      {session && <CashReport session={session} />}
    </Dialog>
  )
}

function CashReport({ session }: { session: CashSession }) {
  const { multiBranch } = useSite()
  const summary = session.summary
  const detail = useCashDetail(session.id)
  const info: CashSessionDetail | undefined = detail.data
  // El cierre excepcional copia la justificación a las observaciones: ya figura en los conteos.
  const shown = new Set((info?.attempts ?? []).map((c) => `Justificación: ${c.justification}`))
  const notes = (session.notes ?? '')
    .split('\n')
    .filter((line) => !shown.has(line))
    .join('\n')
    .trim()
  const difference = Number(session.difference ?? 0)
  const kindLabel = difference === 0 ? 'Cuadrada' : differenceLabel(difference, Number(session.expectedCash ?? 0))
  return (
    <PrintDocument
      title="Arqueo de caja"
      number={session.number}
      period={`${formatDateTime(session.openedAt)} a ${formatDateTime(session.closedAt)}`}
      meta={[
        ...(multiBranch ? [{ label: 'Sucursal', value: session.branchName }] : []),
        { label: 'Estado', value: session.status === 'cerrada' ? 'Cerrada' : 'Abierta' },
        ...(info?.openedBy ? [{ label: 'Abrió', value: info.openedBy }] : []),
        ...(info?.closedBy ? [{ label: 'Contó y cerró', value: info.closedBy }] : []),
      ]}
      status={
        session.closeKind === 'excepcional'
          ? `CIERRE EXCEPCIONAL · ${kindLabel.toUpperCase()} ${formatCurrency(Math.abs(difference))}`
          : undefined
      }
    >
      <DocumentKpis
        columns={3}
        items={[
          { label: 'Fondo inicial', value: formatCurrency(summary?.openingCash ?? 0) },
          { label: 'Ingresos en efectivo', value: formatCurrency(summary?.cashIn ?? 0) },
          { label: 'Egresos en efectivo', value: formatCurrency(summary?.cashOut ?? 0) },
          { label: 'Efectivo esperado', value: formatCurrency(session.expectedCash), strong: true },
          { label: 'Efectivo contado', value: formatCurrency(session.countedCash), strong: true },
          { label: `Diferencia · ${kindLabel}`, value: formatCurrency(session.difference), strong: true },
        ]}
      />
      {summary && (
        <div className="doc-tables grid gap-4">
          <SummaryTables summary={summary} />
        </div>
      )}
      {info && info.attempts.length > 0 && (
        <div className="break-inside-avoid">
          <AttemptsList attempts={info.attempts} />
        </div>
      )}
      {info?.finalDenominations && info.finalDenominations.length > 0 && (
        <section className="break-inside-avoid">
          <h3 className="mb-1 text-sm font-semibold text-ink-900">Conteo final por denominaciones</h3>
          <SimpleTable
            title=""
            headers={['Denominación', 'Cantidad', 'Subtotal']}
            rows={info.finalDenominations.map((d) => [
              `C$ ${d.value}`,
              String(d.qty),
              formatCurrency(round2(d.value * d.qty)),
            ])}
          />
        </section>
      )}
      {/* La autorización y las firmas pasan juntas de hoja: las firmas nunca quedan solas. */}
      <div className="flex break-inside-avoid flex-col gap-4">
        {info?.closeKind === 'excepcional' && (
          <section className="break-inside-avoid rounded-md border-2 border-ink-900 p-3 text-sm">
            <h3 className="font-semibold text-ink-900">Autorización del cierre excepcional</h3>
            <p>
              Autorizó: <strong>{info.authorizedBy ?? '—'}</strong>
              {info.authorizedAt ? ` · ${formatDateTime(info.authorizedAt)}` : ''}
            </p>
            <p className="mt-1">Motivo: {info.exceptionNote}</p>
            {info.selfAuthorized && (
              <p className="mt-1 font-semibold">
                Procedimiento excepcional: autorizó quien participó en el arqueo, por no haber otro administrador.
              </p>
            )}
            <p className="mt-1 text-xs text-ink-600">
              La diferencia real queda registrada y no se modifica: {kindLabel.toLowerCase()} de{' '}
              {formatCurrency(Math.abs(difference))}.
            </p>
          </section>
        )}
        {notes && <p className="text-xs text-ink-700">Observaciones: {notes}</p>}
        <div className="mt-6 grid grid-cols-2 gap-10 text-center text-xs break-inside-avoid text-ink-700">
          <p className="border-t border-ink-500 pt-1">Entregó</p>
          <p className="border-t border-ink-500 pt-1">Revisó</p>
        </div>
      </div>
    </PrintDocument>
  )
}
