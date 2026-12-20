import { CalendarPlus, ChevronLeft, ChevronRight, UserRoundCog } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useStaff } from '@/data/queries'
import { cn } from '@/lib/cn'
import { addDays, clinicDateKey, formatDateKey, startOfWeek } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { StaffMember } from '@/types/domain'
import { IntentNotice } from '../IntentNotice'
import { VIEW_OPTIONS, VISIBLE_HOURS, isDateKey, monthCells, rangeLabel, shiftDate, type AgendaView } from './calendar'
import { PhaseBadge } from '../PhaseBadge'
import { MODULE_REQUIREMENTS, useReadiness } from '../readiness'
import { ReadinessList } from '../ReadinessList'

export function AgendaPage() {
  const module = getModule('agenda')
  const [params, setParams] = useSearchParams()
  const today = clinicDateKey()
  const rawView = params.get('vista')
  const view: AgendaView = rawView === 'semana' || rawView === 'mes' ? rawView : 'dia'
  const rawDate = params.get('fecha')
  const date = isDateKey(rawDate) ? rawDate : today
  const staff = useStaff()
  const { checks } = useReadiness()

  const update = (next: { vista?: AgendaView; fecha?: string }) => {
    const p = new URLSearchParams(params)
    p.delete('nuevo')
    if (next.vista) p.set('vista', next.vista)
    if (next.fecha) p.set('fecha', next.fecha)
    setParams(p, { replace: true })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description={module.summary}
        actions={
          <Button
            icon={<CalendarPlus className="size-4" />}
            disabled
            title="El registro de citas se habilita en la fase 2"
          >
            Nueva cita
          </Button>
        }
      />
      <IntentNotice module={module} />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3 md:flex-row md:items-center md:px-5">
          <div className="flex items-center gap-1">
            <IconButton
              label="Anterior"
              variant="secondary"
              size="sm"
              onClick={() => update({ fecha: shiftDate(view, date, -1) })}
            >
              <ChevronLeft className="size-4" />
            </IconButton>
            <IconButton
              label="Siguiente"
              variant="secondary"
              size="sm"
              onClick={() => update({ fecha: shiftDate(view, date, 1) })}
            >
              <ChevronRight className="size-4" />
            </IconButton>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => update({ fecha: today })}
              disabled={date === today}
              className="ml-1"
            >
              Hoy
            </Button>
            <h2
              className="ml-3 text-base font-semibold first-letter:uppercase"
              aria-live="polite"
              data-testid="agenda-range"
            >
              {rangeLabel(view, date)}
            </h2>
          </div>
          <SegmentedControl
            label="Vista del calendario"
            value={view}
            onChange={(v) => update({ vista: v })}
            options={VIEW_OPTIONS}
            className="md:ml-auto"
          />
        </div>

        <QueryState query={staff}>
          {(data) => {
            const technicians = data.filter((s) => s.isActive && s.isTechnician)
            if (view === 'mes')
              return <MonthGrid date={date} today={today} onPick={(d) => update({ fecha: d, vista: 'dia' })} />
            if (view === 'semana') return <WeekGrid date={date} today={today} />
            if (technicians.length === 0) {
              return (
                <EmptyState
                  icon={<UserRoundCog className="size-6" />}
                  title="No hay técnicos activos"
                  description="La vista diaria muestra una columna por técnico. Los técnicos se crean con la carga inicial del personal."
                  actions={
                    <Link
                      to="/personal"
                      className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline"
                    >
                      Ir a Personal
                    </Link>
                  }
                />
              )
            }
            return <DayGrid technicians={technicians} />
          }}
        </QueryState>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-500">
          Sin citas registradas. Las citas, jornadas, descansos y la detección de conflictos se habilitan en la fase 2.
        </p>
      </Card>

      <Card>
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold">Requisitos para habilitar la agenda</h2>
          <p className="text-sm text-ink-500">Calculados con los datos actuales.</p>
        </div>
        <ReadinessList checks={MODULE_REQUIREMENTS.agenda.map((r) => checks[r])} />
      </Card>
    </div>
  )
}

function HourLabel({ hour }: { hour: number }) {
  return <span className="text-xs text-ink-500 tabular-nums">{`${String(hour).padStart(2, '0')}:00`}</span>
}

function DayGrid({ technicians }: { technicians: StaffMember[] }) {
  return (
    <div
      className="overflow-x-auto"
      data-testid="agenda-day"
      tabIndex={0}
      role="region"
      aria-label="Agenda del día por técnico"
    >
      <div
        className="grid min-w-[36rem]"
        style={{ gridTemplateColumns: `4rem repeat(${technicians.length}, minmax(10rem, 1fr))` }}
      >
        <div className="sticky left-0 border-b border-line bg-surface" />
        {technicians.map((t) => (
          <div
            key={t.id}
            className="border-b border-l border-line bg-ink-50/60 px-3 py-2.5 text-sm font-semibold text-ink-800"
          >
            {t.fullName}
          </div>
        ))}
        {VISIBLE_HOURS.map((h) => (
          <div key={h} className="contents">
            <div className="sticky left-0 h-14 border-b border-line bg-surface px-2 pt-1 text-right">
              <HourLabel hour={h} />
            </div>
            {technicians.map((t) => (
              <div key={t.id} className="h-14 border-b border-l border-line" />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function WeekGrid({ date, today }: { date: string; today: string }) {
  const start = startOfWeek(date)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  return (
    <div
      className="overflow-x-auto"
      data-testid="agenda-week"
      tabIndex={0}
      role="region"
      aria-label="Agenda de la semana"
    >
      <div className="grid min-w-[44rem]" style={{ gridTemplateColumns: '4rem repeat(7, minmax(5.5rem, 1fr))' }}>
        <div className="border-b border-line" />
        {days.map((d) => (
          <div
            key={d}
            className={cn('border-b border-l border-line px-2 py-2 text-center', d === today && 'bg-teal-50')}
          >
            <p className="text-xs text-ink-500 uppercase">{formatDateKey(d, { weekday: 'short' })}</p>
            <p className={cn('font-display text-lg font-semibold', d === today ? 'text-teal-700' : 'text-ink-900')}>
              {formatDateKey(d, { day: 'numeric' })}
            </p>
          </div>
        ))}
        {VISIBLE_HOURS.map((h) => (
          <div key={h} className="contents">
            <div className="h-12 border-b border-line px-2 pt-1 text-right">
              <HourLabel hour={h} />
            </div>
            {days.map((d) => (
              <div key={d} className={cn('h-12 border-b border-l border-line', d === today && 'bg-teal-50/40')} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function MonthGrid({ date, today, onPick }: { date: string; today: string; onPick: (d: string) => void }) {
  const month = date.slice(0, 7)
  const cells = monthCells(date)
  const weekdays = cells.slice(0, 7)
  return (
    <div data-testid="agenda-month">
      <div className="grid grid-cols-7 border-b border-line bg-ink-50/60">
        {weekdays.map((d) => (
          <p key={d} className="px-2 py-2 text-center text-xs font-semibold text-ink-500 uppercase">
            {formatDateKey(d, { weekday: 'short' })}
          </p>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d) => {
          const inMonth = d.slice(0, 7) === month
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick(d)}
              aria-label={formatDateKey(d, { weekday: 'long', day: 'numeric', month: 'long' })}
              aria-current={d === today ? 'date' : undefined}
              className={cn(
                'h-16 border-b border-l border-line p-1.5 text-left align-top transition-colors hover:bg-teal-50/60 md:h-24',
                !inMonth && 'bg-ink-50/50 text-ink-500',
              )}
            >
              <span
                className={cn(
                  'inline-grid size-7 place-items-center rounded-full text-sm tabular-nums',
                  d === today && 'bg-teal-600 font-semibold text-white',
                )}
              >
                {formatDateKey(d, { day: 'numeric' })}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
