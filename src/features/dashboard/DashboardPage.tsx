import {
  AlertTriangle,
  CalendarDays,
  HandCoins,
  ListChecks,
  Plus,
  Receipt,
  ShoppingBag,
  Stethoscope,
  Zap,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Card, CardHeader } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Skeleton } from '@/components/ui/Skeleton'
import { useAppointments, useExpenses, useSalesReport, useSettings, useStock } from '@/data/queries'
import { summarizeStock } from '@/features/inventario/stock'
import { clinicInstant } from '@/lib/clinic-time'
import { cn } from '@/lib/cn'
import { addDays, clinicDateKey, formatCurrency, formatDateKey, greetingFor } from '@/lib/format'
import { CURRENT_PHASE, QUICK_ACTIONS, getModule, quickActionHref, type ModuleId } from '@/navigation/modules'
import { useReadiness, type CheckId } from '../readiness'
import { ReadinessList } from '../ReadinessList'
import { PendingReviewNotice } from './PendingReviewNotice'
import { periodRange, type Period } from './period'

function formatRange({ from, to }: { from: string; to: string }): string {
  if (from === to) return formatDateKey(from, { weekday: 'long', day: 'numeric', month: 'long' })
  return `${formatDateKey(from, { day: 'numeric', month: 'short' })} – ${formatDateKey(to, { day: 'numeric', month: 'short' })}`
}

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

const PERIOD_OPTIONS = [
  { value: 'hoy', label: 'Hoy' },
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mes' },
] as const

export function DashboardPage() {
  const settings = useSettings()
  const readiness = useReadiness()
  const [period, setPeriod] = useState<Period>('hoy')
  const today = clinicDateKey()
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
    ...agendaValues(),
  }
  function agendaValues(): Record<string, { value: number; hint: string }> {
    return appointments.data
      ? {
          citas: {
            value: appointments.data.filter((a) => a.status !== 'cancelada' && a.status !== 'no_asistio').length,
            hint: `${appointments.data.filter((a) => a.status === 'programada').length} sin confirmar · ${appointments.data.filter((a) => a.status === 'cancelada').length} cancelada(s)`,
          },
          atenciones: {
            value: appointments.data.filter((a) => a.status === 'finalizada').length,
            hint: `${appointments.data.filter((a) => a.status === 'en_atencion').length} en atención · ${appointments.data.filter((a) => a.status === 'no_asistio').length} inasistencia(s)`,
          },
        }
      : {}
  }

  const setup = SETUP_CHECKS.map((id) => readiness.checks[id])
  const completed = setup.filter((c) => c.done).length
  const progress = Math.round((completed / setup.length) * 100)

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
            <>
              Resumen operativo de <span className="font-medium text-ink-700">{settings.data.tradeName}</span>.
            </>
          ) : settings.isPending ? (
            <Skeleton className="h-5 w-64" />
          ) : (
            'Resumen operativo de la clínica.'
          )
        }
        actions={<SegmentedControl label="Período" value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />}
      />

      <PendingReviewNotice />

      <section aria-labelledby="indicadores-titulo">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="indicadores-titulo" className="text-base font-semibold">
            Indicadores
          </h2>
          <p className="text-sm text-ink-500 first-letter:uppercase" data-testid="period-range">
            {formatRange(range)}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {INDICATORS.map((ind) => {
            const m = getModule(ind.module)
            return (
              <Link
                key={ind.id}
                to={m.path}
                className="group rounded-2xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-teal-200"
                data-testid={`indicador-${ind.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-medium text-ink-600">
                    <span
                      aria-hidden
                      className="grid size-7 place-items-center rounded-lg bg-ink-100 text-ink-600 group-hover:bg-teal-50 group-hover:text-teal-700"
                    >
                      {ind.icon}
                    </span>
                    {ind.label}
                  </span>
                  <span className="text-xs text-ink-500">{m.label}</span>
                </div>
                {values[ind.id] ? (
                  <>
                    <p className="mt-2 font-display text-3xl font-bold text-ink-900 tabular-nums">
                      {values[ind.id]!.value}
                    </p>
                    <p className="text-xs text-ink-500">{values[ind.id]!.hint}</p>
                  </>
                ) : m.phase <= CURRENT_PHASE &&
                  (appointments.isPending || sales.isPending || stock.isPending || expenses.isPending) ? (
                  <Skeleton className="mt-3 h-8 w-16" />
                ) : (
                  <>
                    <p className="mt-3 font-display text-lg font-semibold text-ink-500">Sin datos</p>
                    <p className="text-xs text-ink-500">Se calcula con operaciones reales desde la fase {m.phase}.</p>
                  </>
                )}
              </Link>
            )
          })}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader
            icon={<ListChecks className="size-4" />}
            title="Configuración inicial"
            description="Lo necesario para operar, calculado con los datos actuales."
            actions={
              !readiness.isPending && (
                <span className="text-sm font-semibold text-ink-700 tabular-nums" data-testid="setup-progress">
                  {completed}/{setup.length}
                </span>
              )
            }
          />
          <div className="px-5 pt-4">
            <div
              className="h-2 overflow-hidden rounded-full bg-ink-100"
              role="progressbar"
              aria-label="Progreso de configuración"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-500 to-leaf-500 transition-[width]"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
          <div className="pt-2">
            <ReadinessList checks={setup} />
          </div>
        </Card>

        <Card className="h-fit">
          <CardHeader icon={<Zap className="size-4" />} title="Acciones rápidas" />
          <ul className="p-2">
            {QUICK_ACTIONS.map((a) => {
              const m = getModule(a.module)
              return (
                <li key={a.id}>
                  <Link
                    to={quickActionHref(a)}
                    className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-ink-800 hover:bg-ink-50"
                  >
                    <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-teal-50 text-teal-700">
                      <Plus className="size-4" />
                    </span>
                    <span className="flex-1 font-medium">{a.label}</span>
                    <span className={cn('text-xs', m.phase > CURRENT_PHASE ? 'text-ink-500' : 'text-leaf-700')}>
                      {m.phase > CURRENT_PHASE ? `Fase ${m.phase}` : 'Disponible'}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}
