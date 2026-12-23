import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  HandCoins,
  ListChecks,
  PackageSearch,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Stethoscope,
  Wallet,
} from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Skeleton } from '@/components/ui/Skeleton'
import {
  useAppointments,
  useCashSessions,
  useCashSummary,
  useExpenses,
  useSales,
  useSalesReport,
  usePendingCharges,
  useSettings,
  useStock,
} from '@/data/queries'
import { AppointmentStatusBadge } from '@/features/agenda/AppointmentStatusBadge'
import { summarizeStock } from '@/features/inventario/stock'
import { daysSince, pendingChargesRange } from '@/features/ventas/appointmentCharge'
import { clinicInstant, clinicParts, clinicTime } from '@/lib/clinic-time'
import { cn } from '@/lib/cn'
import { addDays, clinicDateKey, formatCurrency, formatDateKey, greetingFor } from '@/lib/format'
import { getModule, type ModuleId } from '@/navigation/modules'
import { useReadiness, type CheckId } from '../readiness'
import { ReadinessList } from '../ReadinessList'
import { CashAlertsBanner } from '../operacion/CajaPage'
import { PendingReviewNotice } from './PendingReviewNotice'
import { periodRange, type Period } from './period'

const SETUP_CHECKS: CheckId[] = [
  'clinica',
  'sucursal',
  'almacen',
  'medios',
  'personal',
  'tecnicos',
  'servicios',
  'tarifas',
  'productos',
  'suministros',
]

/** Citas atendidas (o en atención) que todavía no tienen su venta. */
const TO_CHARGE = new Set(['en_atencion', 'finalizada'])

const linkClass = 'text-sm font-medium text-teal-700 underline-offset-4 hover:underline'

/** Inicio operativo: lo que la recepción necesita ver y hacer hoy. */
export function DashboardPage() {
  const { can } = useAuth()
  const settings = useSettings()
  const readiness = useReadiness()
  const today = clinicDateKey()
  const appointments = useAppointments({
    from: clinicInstant(today, '00:00'),
    to: clinicInstant(addDays(today, 1), '00:00'),
  })
  const canSell = can('sales.read')
  const todaySales = useSales({ from: today, to: today, status: 'confirmada' }, canSell)

  const setup = SETUP_CHECKS.map((id) => readiness.checks[id])
  const completed = setup.filter((c) => c.done).length

  const charged = new Set((todaySales.data ?? []).map((s) => s.appointmentId).filter(Boolean))
  const todayList = (appointments.data ?? []).toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))
  const pending = todayList.filter((a) => TO_CHARGE.has(a.status) && !charged.has(a.id))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={
          <span className="text-sm font-medium text-teal-700 first-letter:uppercase">
            {formatDateKey(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
        }
        title={greetingFor()}
        description={
          settings.data ? (
            <span className="font-medium text-ink-700">{settings.data.tradeName}</span>
          ) : settings.isPending ? (
            <Skeleton className="h-5 w-48" />
          ) : undefined
        }
      />

      <nav aria-label="Acciones principales" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {can('agenda.write') && (
          <BigAction to="/agenda?nuevo=cita" icon={<CalendarPlus className="size-6" />} label="Nueva cita" primary />
        )}
        {can('sales.write') && <BigAction to="/ventas" icon={<ShoppingBag className="size-6" />} label="Cobrar" />}
        {can('finance.write') && (
          <BigAction to="/gastos?nuevo=gasto" icon={<Receipt className="size-6" />} label="Registrar gasto" />
        )}
      </nav>

      {can('cash.authorize') && <CashAlertsBanner />}
      {can('settings.write') && <PendingReviewNotice />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader
              icon={<CalendarDays className="size-4" />}
              title="Citas de hoy"
              actions={
                <Link to="/agenda" className={linkClass}>
                  Ver agenda
                </Link>
              }
            />
            {appointments.isPending ? (
              <div className="p-5">
                <Skeleton className="h-6 w-full" />
              </div>
            ) : appointments.isError ? (
              <LoadError what="las citas de hoy" queries={[appointments]} />
            ) : todayList.length === 0 ? (
              <p className="px-5 py-6 text-sm text-ink-500">No hay citas para hoy.</p>
            ) : (
              <ol className="divide-y divide-line" data-testid="citas-hoy">
                {todayList.map((a) => (
                  <li key={a.id}>
                    <Link
                      to={`/agenda?cita=${a.id}`}
                      className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-ink-50/70"
                    >
                      <span className="w-12 shrink-0 text-sm font-semibold text-ink-900 tabular-nums">
                        {clinicTime(a.startsAt)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink-900">{a.patientName}</span>
                        <span className="block truncate text-sm text-ink-500">
                          {a.serviceName} · {a.staffName}
                        </span>
                      </span>
                      {canSell && charged.has(a.id) ? (
                        <span className="rounded-full bg-leaf-50 px-2 py-0.5 text-xs font-medium text-leaf-800 ring-1 ring-leaf-100">
                          Cobrada
                        </span>
                      ) : (
                        <AppointmentStatusBadge status={a.status} />
                      )}
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          {canSell && (
            <Card>
              <CardHeader icon={<HandCoins className="size-4" />} title="Cobros pendientes" />
              {appointments.isError || todaySales.isError ? (
                // Sin citas o sin ventas no se sabe qué falta cobrar: nunca se afirma que todo está cobrado.
                <LoadError what="los cobros pendientes" queries={[appointments, todaySales]} />
              ) : appointments.isPending || todaySales.isPending ? (
                <div className="p-5">
                  <Skeleton className="h-6 w-full" />
                </div>
              ) : pending.length === 0 ? (
                <p className="px-5 py-6 text-sm text-ink-500">Todas las atenciones de hoy están cobradas.</p>
              ) : (
                <ul className="divide-y divide-line" data-testid="cobros-pendientes">
                  {pending.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink-900">{a.patientName}</span>
                        <span className="block truncate text-sm text-ink-500">
                          {clinicTime(a.startsAt)} · {a.serviceName} · {a.staffName}
                        </span>
                      </span>
                      <Link
                        to={`/ventas?cita=${a.id}`}
                        className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-700 px-4 text-sm font-medium text-white shadow-card hover:bg-teal-800"
                      >
                        <ShoppingBag aria-hidden className="size-4" /> Cobrar
                        <span className="sr-only"> a {a.patientName}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <PreviousCharges today={today} />
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-6">
          {can('finance.read') && <SalesToday today={today} />}
          {can('cash.read') && <CashStatus />}
          {can('inventory.read') && <Restock />}
        </div>
      </div>

      {can('settings.write') && !readiness.isPending && completed < setup.length && (
        <Card>
          <CardHeader
            icon={<ListChecks className="size-4" />}
            title="Configuración inicial"
            description="Complete estos datos para operar sin interrupciones."
            actions={
              <span className="text-sm font-semibold text-ink-700 tabular-nums" data-testid="setup-progress">
                {completed}/{setup.length}
              </span>
            }
          />
          <ReadinessList checks={setup.filter((c) => !c.done)} />
        </Card>
      )}

      {can('finance.read') && <PeriodSummary today={today} />}
    </div>
  )
}

/** Error de carga dentro de una tarjeta del Inicio: dice qué faltó y permite reintentar. */
function LoadError({
  what,
  queries,
  inset = true,
}: {
  what: string
  queries: { isError: boolean; isFetching: boolean; refetch: () => unknown }[]
  inset?: boolean
}) {
  return (
    <div role="alert" className={cn('flex flex-wrap items-center gap-3 text-sm', inset && 'px-5 py-4')}>
      <p className="min-w-0 flex-1 text-ink-700">
        No se pudieron cargar {what}. Revise la conexión e intente de nuevo.
      </p>
      <Button
        variant="secondary"
        size="sm"
        icon={<RefreshCw className="size-4" />}
        loading={queries.some((q) => q.isError && q.isFetching)}
        onClick={() => queries.forEach((q) => q.isError && q.refetch())}
      >
        Reintentar
      </Button>
    </div>
  )
}

function BigAction({ to, icon, label, primary }: { to: string; icon: ReactNode; label: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        'flex h-20 items-center gap-4 rounded-2xl border px-5 text-lg font-semibold shadow-card transition-colors',
        primary
          ? 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
          : 'border-line bg-surface text-ink-900 hover:border-teal-300 hover:bg-teal-50/60',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-11 place-items-center rounded-xl',
          primary ? 'bg-white/15 text-white' : 'bg-teal-50 text-teal-700',
        )}
      >
        {icon}
      </span>
      {label}
    </Link>
  )
}

function SalesToday({ today }: { today: string }) {
  const sales = useSalesReport({ from: today, to: today })
  return (
    <Card>
      <CardHeader
        icon={<ShoppingBag className="size-4" />}
        title="Ventas de hoy"
        actions={
          <Link to="/ventas?vista=historial" className={linkClass}>
            Ver ventas
          </Link>
        }
      />
      <div className="px-5 py-4" data-testid="ventas-hoy">
        {sales.isPending ? (
          <Skeleton className="h-9 w-32" />
        ) : sales.data ? (
          <>
            <p className="font-display text-3xl font-bold text-ink-900 tabular-nums">
              {formatCurrency(sales.data.summary.net)}
            </p>
            <p className="text-sm text-ink-500">
              {sales.data.summary.operations} {sales.data.summary.operations === 1 ? 'venta' : 'ventas'}
            </p>
            {sales.data.byPayment.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                {sales.data.byPayment.map((p) => (
                  <li key={p.paymentMethodId} className="flex justify-between gap-2">
                    <span className="text-ink-600">{p.name}</span>
                    <span className="font-medium text-ink-900 tabular-nums">{formatCurrency(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <LoadError what="las ventas de hoy" queries={[sales]} inset={false} />
        )}
      </div>
    </Card>
  )
}

function CashStatus() {
  const sessions = useCashSessions()
  const open = (sessions.data ?? []).filter((s) => s.status === 'abierta')
  const summary = useCashSummary(open.length === 1 ? open[0]!.id : null)
  return (
    <Card>
      <CardHeader
        icon={<Wallet className="size-4" />}
        title="Caja"
        actions={
          <Link to="/caja" className={linkClass}>
            {open.length ? 'Ir a caja' : 'Abrir caja'}
          </Link>
        }
      />
      <div className="px-5 py-4" data-testid="estado-caja">
        {sessions.isPending ? (
          <Skeleton className="h-6 w-32" />
        ) : sessions.isError ? (
          <LoadError what="el estado de la caja" queries={[sessions]} inset={false} />
        ) : open.length === 0 ? (
          <p className="flex items-center gap-2 font-medium text-ink-800">
            <span aria-hidden className="size-2.5 rounded-full bg-ink-300" /> Cerrada
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2 font-medium text-leaf-800">
              <span aria-hidden className="size-2.5 rounded-full bg-leaf-500" /> Abierta desde las{' '}
              {clinicTime(open[0]!.openedAt)}
            </p>
            {summary.data && (
              <p className="mt-1 text-sm text-ink-600">
                Efectivo esperado:{' '}
                <span className="font-semibold text-ink-900 tabular-nums">
                  {formatCurrency(summary.data.expectedCash)}
                </span>
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  )
}

function Restock() {
  const stock = useStock()
  const low = stock.data
    ? summarizeStock(stock.data, null).filter((i) => i.state === 'agotado' || i.state === 'bajo_minimo')
    : []
  return (
    <Card>
      <CardHeader
        icon={<PackageSearch className="size-4" />}
        title="Por reponer"
        actions={
          <Link to="/inventario" className={linkClass}>
            Inventario
          </Link>
        }
      />
      <div data-testid="por-reponer">
        {stock.isPending ? (
          <div className="px-5 py-4">
            <Skeleton className="h-6 w-full" />
          </div>
        ) : stock.isError ? (
          <LoadError what="las existencias" queries={[stock]} />
        ) : low.length === 0 ? (
          <p className="px-5 py-4 text-sm text-ink-500">Todo está sobre el mínimo.</p>
        ) : (
          <ul className="divide-y divide-line">
            {low.slice(0, 6).map((i) => (
              <li key={i.itemId} className="flex items-center justify-between gap-2 px-5 py-2.5 text-sm">
                <span className="min-w-0 truncate text-ink-900">{i.name}</span>
                <span
                  className={cn(
                    'shrink-0 font-medium tabular-nums',
                    i.state === 'agotado' ? 'text-rose-700' : 'text-amber-800',
                  )}
                >
                  {i.state === 'agotado' ? 'Agotado' : `Quedan ${i.quantity}`}
                </span>
              </li>
            ))}
            {low.length > 6 && <li className="px-5 py-2.5 text-sm text-ink-500">y {low.length - 6} más</li>}
          </ul>
        )}
      </div>
    </Card>
  )
}

// ─────────────────────────────────────────── Resumen por período (a la vista solo si se pide)
interface Indicator {
  id: string
  label: string
  icon: ReactNode
  module: ModuleId
}

const INDICATORS: Indicator[] = [
  { id: 'citas', label: 'Citas agendadas', icon: <CalendarDays className="size-4" />, module: 'agenda' },
  { id: 'atenciones', label: 'Atenciones finalizadas', icon: <Stethoscope className="size-4" />, module: 'agenda' },
  { id: 'ventas', label: 'Ventas y cobros', icon: <ShoppingBag className="size-4" />, module: 'ventas' },
  { id: 'gastos', label: 'Gastos', icon: <Receipt className="size-4" />, module: 'gastos' },
  { id: 'stock', label: 'Stock bajo', icon: <AlertTriangle className="size-4" />, module: 'inventario' },
  { id: 'comisiones', label: 'Comisiones', icon: <HandCoins className="size-4" />, module: 'reportes' },
]

const PERIOD_OPTIONS = [
  { value: 'hoy', label: 'Hoy' },
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mes' },
] as const

function formatRange({ from, to }: { from: string; to: string }): string {
  if (from === to) return formatDateKey(from, { weekday: 'long', day: 'numeric', month: 'long' })
  return `${formatDateKey(from, { day: 'numeric', month: 'short' })} – ${formatDateKey(to, { day: 'numeric', month: 'short' })}`
}

function PeriodSummary({ today }: { today: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <section aria-labelledby={`${id}-t`} className="rounded-2xl border border-line bg-surface shadow-card">
      <h2 id={`${id}-t`} className="text-base font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-c`}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          Resumen de la semana y el mes
          <ChevronDown aria-hidden className={cn('size-5 text-ink-500 transition-transform', open && 'rotate-180')} />
        </button>
      </h2>
      {open && (
        <div id={`${id}-c`} className="border-t border-line px-5 py-4">
          <PeriodIndicators today={today} />
        </div>
      )}
    </section>
  )
}

function PeriodIndicators({ today }: { today: string }) {
  const [period, setPeriod] = useState<Period>('semana')
  const range = periodRange(period, today)
  const appointments = useAppointments({
    from: clinicInstant(range.from, '00:00'),
    to: clinicInstant(addDays(range.to, 1), '00:00'),
  })
  const sales = useSalesReport(range)
  const expenses = useExpenses(range)
  const stock = useStock()
  const lowStock = stock.data
    ? summarizeStock(stock.data, null).filter((i) => i.state === 'agotado' || i.state === 'bajo_minimo')
    : null
  const appts = appointments.data
  const values: Record<string, { value: number | string; hint: string } | undefined> = {
    ...(sales.data && {
      ventas: {
        value: formatCurrency(sales.data.summary.net),
        hint: `${sales.data.summary.operations} venta(s) · ${sales.data.byPayment.map((p) => `${p.name} ${formatCurrency(p.amount)}`).join(' · ') || 'sin cobros'}`,
      },
      comisiones: {
        value: formatCurrency(sales.data.byStaff.reduce((a, r) => a + Number(r.commission), 0)),
        hint: 'Devengadas según reglas vigentes; se pagan en planilla',
      },
    }),
    ...(expenses.data && {
      gastos: (() => {
        const active = expenses.data.filter((e) => e.status === 'registrado')
        return {
          value: formatCurrency(active.reduce((a, e) => a + Number(e.amount), 0)),
          hint: `${active.length} gasto(s) registrado(s)`,
        }
      })(),
    }),
    ...(lowStock && {
      stock: {
        value: lowStock.length,
        hint: lowStock.length
          ? lowStock
              .slice(0, 3)
              .map((i) => i.name)
              .join(' · ')
          : 'Todo sobre el mínimo',
      },
    }),
    ...(appts && {
      citas: {
        value: appts.filter((a) => a.status !== 'cancelada' && a.status !== 'no_asistio').length,
        hint: `${appts.filter((a) => a.status === 'programada').length} sin confirmar · ${appts.filter((a) => a.status === 'cancelada').length} cancelada(s)`,
      },
      atenciones: {
        value: appts.filter((a) => a.status === 'finalizada').length,
        hint: `${appts.filter((a) => a.status === 'en_atencion').length} en atención · ${appts.filter((a) => a.status === 'no_asistio').length} inasistencia(s)`,
      },
    }),
  }
  const loading = appointments.isPending || sales.isPending || stock.isPending || expenses.isPending
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl label="Período" value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />
        <p className="text-sm text-ink-500 first-letter:uppercase" data-testid="period-range">
          {formatRange(range)}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {INDICATORS.map((ind) => {
          const m = getModule(ind.module)
          const v = values[ind.id]
          return (
            <Link
              key={ind.id}
              to={m.path}
              className="group rounded-xl border border-line p-4 transition-colors hover:border-teal-200"
              data-testid={`indicador-${ind.id}`}
            >
              <span className="flex items-center gap-2 text-sm font-medium text-ink-600">
                <span
                  aria-hidden
                  className="grid size-7 place-items-center rounded-lg bg-ink-100 text-ink-600 group-hover:bg-teal-50 group-hover:text-teal-700"
                >
                  {ind.icon}
                </span>
                {ind.label}
              </span>
              {v ? (
                <>
                  <p className="mt-2 font-display text-2xl font-bold text-ink-900 tabular-nums">{v.value}</p>
                  <p className="text-xs text-ink-500">{v.hint}</p>
                </>
              ) : loading ? (
                <Skeleton className="mt-3 h-8 w-16" />
              ) : (
                <p className="mt-3 text-sm text-ink-500">Sin datos</p>
              )}
            </Link>
          )
        })}
      </div>
    </div>
  )
}

const SHOWN_PREVIOUS = 5

/**
 * Atenciones finalizadas de días anteriores sin venta confirmada. Consulta acotada en el servidor
 * (rango de `PENDING_LOOKBACK_DAYS` días y `PENDING_LIMIT` filas, con el total exacto); se muestran
 * las más recientes y el resto a pedido, para no recargar el Inicio.
 */
function PreviousCharges({ today }: { today: string }) {
  const range = useMemo(() => pendingChargesRange(today), [today])
  const previous = usePendingCharges(range)
  const [all, setAll] = useState(false)
  const id = useId()
  if (previous.isPending) return null
  if (previous.isError)
    return (
      <div className="border-t border-line">
        <LoadError what="los cobros de días anteriores" queries={[previous]} />
      </div>
    )
  const { rows, total } = previous.data
  if (total === 0) return null
  const shown = all ? rows : rows.slice(0, SHOWN_PREVIOUS)
  return (
    <section aria-labelledby={id} className="border-t border-line">
      <h3 id={id} className="flex items-center gap-2 px-5 pt-4 text-sm font-semibold text-ink-900">
        <AlertTriangle aria-hidden className="size-4 text-amber-600" />
        De días anteriores
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-100">
          {total}
        </span>
      </h3>
      <ul className="divide-y divide-line" data-testid="cobros-atrasados">
        {shown.map((a) => {
          const days = daysSince(a.startsAt, today)
          const day = clinicParts(a.startsAt).dateKey
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink-900">{a.patientName}</span>
                <span className="block truncate text-sm text-ink-500">
                  {formatDateKey(day, { weekday: 'short', day: 'numeric', month: 'short' })} · {clinicTime(a.startsAt)}{' '}
                  · {a.serviceName} · {a.staffName}
                </span>
              </span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs font-medium ring-1',
                  days >= 7 ? 'bg-rose-50 text-rose-800 ring-rose-100' : 'bg-amber-50 text-amber-800 ring-amber-100',
                )}
              >
                {days === 1 ? 'Ayer' : `Hace ${days} días`}
              </span>
              <Link
                to={`/ventas?cita=${a.id}`}
                aria-label={`Cobrar a ${a.patientName}, atención del ${formatDateKey(day, { day: 'numeric', month: 'long' })}`}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-teal-700 px-4 text-sm font-medium text-teal-800 hover:bg-teal-50"
              >
                <ShoppingBag aria-hidden className="size-4" /> Cobrar
              </Link>
            </li>
          )
        })}
      </ul>
      {(rows.length > SHOWN_PREVIOUS || total > rows.length) && (
        <div className="flex flex-wrap items-center gap-3 px-5 pb-4 text-sm text-ink-500">
          {rows.length > SHOWN_PREVIOUS && (
            <button type="button" className={linkClass} onClick={() => setAll((v) => !v)}>
              {all ? 'Mostrar menos' : `Mostrar ${rows.length - SHOWN_PREVIOUS} más`}
            </button>
          )}
          {total > rows.length && (
            <span>
              Se listan los {rows.length} más recientes de {total}. Los demás se cobran desde la cita en la agenda o en
              el expediente del paciente.
            </span>
          )}
        </div>
      )}
    </section>
  )
}
