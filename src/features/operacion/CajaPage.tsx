import { ArrowDownLeft, Eye, ArrowUpRight, Lock, Printer, Unlock, Wallet } from 'lucide-react'
import { useState } from 'react'
import { usePrint } from '@/components/print/print-context'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { InputField, TextareaField } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useCashSessions, useCashSummary, useCommerceAction, useSettings } from '@/data/queries'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { useRequestId } from '@/lib/request-id'
import { getModule } from '@/navigation/modules'
import type { CashFlowSource, CashSession, CashSummary } from '@/types/operations'
import type { ClinicSettings } from '@/types/domain'
import { PhaseBadge } from '../PhaseBadge'
import { parseMoney, round2 } from './money'
import { useBranchChoice } from './hooks'
import { BranchSelect, MoneyField } from './shared'

const SOURCE_LABEL: Record<CashFlowSource, string> = {
  venta: 'Ventas',
  anulacion_venta: 'Ventas anuladas',
  gasto: 'Gastos',
  anulacion_gasto: 'Gastos anulados',
  pago_compra: 'Pagos a proveedores',
  reversa_compra: 'Compras anuladas',
  ingreso_manual: 'Ingresos manuales',
  egreso_manual: 'Retiros manuales',
  adelanto: 'Adelantos',
  anulacion_adelanto: 'Adelantos anulados',
  pago_planilla: 'Pagos de planilla',
}

/** Caja por sucursal: apertura con fondo, movimientos y cierre con arqueo del efectivo. */
export function CajaPage() {
  const module = getModule('caja')
  const sessions = useCashSessions()
  const branch = useBranchChoice()
  const [opening, setOpening] = useState(false)
  const [detail, setDetail] = useState<CashSession | null>(null)
  const open = (sessions.data ?? []).find((s) => s.status === 'abierta' && s.branchId === branch.branch?.id) ?? null

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description="Abra la caja al iniciar el día con el fondo en efectivo y ciérrela contando el dinero. Ventas, gastos y pagos en efectivo se suman solos."
        actions={<BranchSelect value={branch} />}
      />
      {open ? (
        <OpenSession session={open} />
      ) : (
        <Card className="p-6">
          <EmptyState
            compact
            icon={<Wallet className="size-5" />}
            title="La caja está cerrada"
            description="Las ventas se pueden cobrar igual, pero solo las hechas con la caja abierta entran en el arqueo."
            actions={
              <Button variant="accent" icon={<Unlock className="size-4" />} onClick={() => setOpening(true)}>
                Abrir caja
              </Button>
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
                        <span className="text-xs text-ink-500">{r.branchName}</span>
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
                    cell: (r) => <DifferenceBadge value={r.difference} />,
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

function DifferenceBadge({ value }: { value: string | null }) {
  const n = Number(value ?? 0)
  if (n === 0) return <Badge tone="success">Cuadra</Badge>
  return <Badge tone={n < 0 ? 'danger' : 'warning'}>{(n > 0 ? '+' : '') + formatCurrency(n)}</Badge>
}

function OpenSession({ session }: { session: CashSession }) {
  const summary = useCashSummary(session.id)
  const [movement, setMovement] = useState<'ingreso' | 'egreso' | null>(null)
  const [closing, setClosing] = useState(false)
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <p className="flex items-center gap-2 font-display text-lg font-semibold">
            {session.number} <Badge tone="success">Abierta</Badge>
          </p>
          <p className="text-sm text-ink-500">
            {session.branchName} · desde {formatDateTime(session.openedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            icon={<ArrowDownLeft className="size-4" />}
            onClick={() => setMovement('ingreso')}
          >
            Ingreso
          </Button>
          <Button variant="secondary" icon={<ArrowUpRight className="size-4" />} onClick={() => setMovement('egreso')}>
            Retiro
          </Button>
          <Button variant="accent" icon={<Lock className="size-4" />} onClick={() => setClosing(true)}>
            Cerrar caja
          </Button>
        </div>
      </div>
      <QueryState query={summary}>{(s) => <SummaryView summary={s} />}</QueryState>
      <MovementDialog sessionId={session.id} kind={movement} onClose={() => setMovement(null)} />
      {summary.data && (
        <CloseDialog open={closing} session={session} summary={summary.data} onClose={() => setClosing(false)} />
      )}
    </Card>
  )
}

/** `printed`: en papel las dos tablas van una debajo de la otra; lado a lado no caben sus columnas. */
function SummaryView({ summary, printed = false }: { summary: CashSummary; printed?: boolean }) {
  const tiles = [
    { label: 'Fondo inicial', value: summary.openingCash },
    { label: 'Entradas de efectivo', value: summary.cashIn },
    { label: 'Salidas de efectivo', value: summary.cashOut },
    { label: 'Efectivo esperado', value: summary.expectedCash, strong: true },
  ]
  return (
    <div className="flex flex-col gap-4 p-5">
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
      <div className={printed ? 'flex flex-col gap-4' : 'grid gap-4 md:grid-cols-2'}>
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
      </div>
    </div>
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
            <tr className="border-b border-line text-left text-xs text-ink-500">
              {headers.map((h, i) => (
                <th key={h} className={`py-1 font-medium ${i > 0 ? 'text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]} className="border-b border-ink-100">
                {r.map((c, i) => (
                  <td key={i} className={`py-1 ${i > 0 ? 'text-right tabular-nums' : ''}`}>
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
  onClose,
}: {
  sessionId: string
  kind: 'ingreso' | 'egreso' | null
  onClose: () => void
}) {
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const request = useRequestId()
  const action = useCommerceAction((g, v: Parameters<typeof g.operations.cashMovement>[0]) =>
    g.operations.cashMovement(v),
  )
  const close = () => {
    setAmount('')
    setReason('')
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    const value = parseMoney(amount)
    if (!value || !kind) return setError('Escriba el monto.')
    if (reason.trim().length < 3) return setError('Escriba el motivo.')
    const input = { sessionId, kind, amount: value, reason: reason.trim() }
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
  const [counted, setCounted] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const action = useCommerceAction((g, v: { sessionId: string; countedCash: number; notes: string | null }) =>
    g.operations.closeCash(v),
  )
  const value = parseMoney(counted)
  const diff = value === null ? null : round2(value - Number(summary.expectedCash))
  const close = () => {
    setCounted('')
    setNotes('')
    setError(null)
    onClose()
  }
  const submit = () => {
    const v = counted.trim() === '0' ? 0 : value
    if (v === null) return setError('Escriba el efectivo contado.')
    action.mutate(
      { sessionId: session.id, countedCash: v, notes: notes.trim() || null },
      {
        onSuccess: () => {
          toast.success('Caja cerrada', diff === 0 ? 'El efectivo cuadra.' : `Diferencia ${formatCurrency(diff)}`)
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
      title={`Cerrar ${session.number}`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={action.isPending} onClick={submit}>
            Cerrar caja
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          Efectivo esperado: <strong className="tabular-nums">{formatCurrency(summary.expectedCash)}</strong>
        </p>
        <MoneyField label="Efectivo contado" required value={counted} onChange={setCounted} autoFocus />
        {diff !== null && (
          <p className="text-sm">
            Diferencia: <DifferenceBadge value={String(diff)} />
          </p>
        )}
        <TextareaField label="Observaciones" value={notes} onChange={(e) => setNotes(e.target.value)} />
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function ClosedDialog({ session, onClose }: { session: CashSession | null; onClose: () => void }) {
  const { print } = usePrint()
  const settings = useSettings()
  return (
    <Dialog
      open={session !== null}
      onClose={onClose}
      title={session ? `Caja ${session.number}` : 'Caja'}
      footer={
        session && (
          <Button
            icon={<Printer className="size-4" />}
            onClick={() => print(<CashReport session={session} settings={settings.data} />, `Arqueo ${session.number}`)}
          >
            Imprimir arqueo
          </Button>
        )
      }
    >
      {session && <CashReport session={session} settings={settings.data} />}
    </Dialog>
  )
}

function CashReport({ session, settings }: { session: CashSession; settings: ClinicSettings | undefined }) {
  return (
    <article className="flex flex-col gap-3 text-sm text-ink-900">
      <header>
        <p className="font-display text-lg font-bold">{settings?.tradeName ?? 'Podo Life'} — Arqueo de caja</p>
        <p className="text-xs text-ink-600">
          {session.number} · {session.branchName} · {formatDateTime(session.openedAt)} a{' '}
          {formatDateTime(session.closedAt)}
        </p>
      </header>
      {session.summary && <SummaryView summary={session.summary} printed />}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-ink-500">Efectivo esperado</dt>
        <dd className="tabular-nums">{formatCurrency(session.expectedCash)}</dd>
        <dt className="text-ink-500">Efectivo contado</dt>
        <dd className="tabular-nums">{formatCurrency(session.countedCash)}</dd>
        <dt className="text-ink-500">Diferencia</dt>
        <dd className="font-semibold tabular-nums">{formatCurrency(session.difference)}</dd>
        {session.notes && (
          <>
            <dt className="text-ink-500">Observaciones</dt>
            <dd>{session.notes}</dd>
          </>
        )}
      </dl>
    </article>
  )
}
