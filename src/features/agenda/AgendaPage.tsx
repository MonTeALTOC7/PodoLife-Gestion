import { useAuth } from '@/auth/AuthContext'
import { CalendarPlus, ChevronLeft, ChevronRight, UserRoundCog } from 'lucide-react'
import { useMemo, useState, type MouseEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { TableSkeleton } from '@/components/ui/Skeleton'
import { toAppError } from '@/data/errors'
import { useAppointments, useBranches, useSchedules, useStaff, useTimeOff } from '@/data/queries'
import { clinicParts, clinicTime, weekdayOfKey } from '@/lib/clinic-time'
import { cn } from '@/lib/cn'
import { clinicDateKey, formatDateKey } from '@/lib/format'
import { PHONE_QUERY, useMediaQuery } from '@/lib/useMediaQuery'
import { useNow } from '@/lib/useNow'
import { getModule } from '@/navigation/modules'
import type { Appointment, ScheduleBlock, StaffMember, TimeOff } from '@/types/domain'
import { AppointmentDetail } from './AppointmentDetail'
import { AppointmentDialog, type AppointmentDraft } from './AppointmentDialog'
import { AppointmentStatusBadge } from './AppointmentStatusBadge'
import { STATUS_LABELS, workWindows } from './availability'
import {
  VIEW_OPTIONS,
  floorTo,
  isDateKey,
  layoutLanes,
  monthCells,
  rangeLabel,
  shiftDate,
  viewRange,
  type AgendaView,
} from './calendar'
import { RemindersPanel } from './RemindersPanel'
import { STATUS_BLOCK } from './status-style'

const HOUR_PX = 56
const ACTIVE = new Set(['programada', 'confirmada', 'en_atencion', 'finalizada'])
const minuteOf = (iso: string) => clinicParts(iso).minutes

export function AgendaPage() {
  const canWrite = useAuth().can('agenda.write')
  const module = getModule('agenda')
  const [params, setParams] = useSearchParams()
  const today = clinicDateKey()
  const rawView = params.get('vista')
  const view: AgendaView = rawView === 'semana' || rawView === 'mes' ? rawView : 'dia'
  const rawDate = params.get('fecha')
  const date = isDateKey(rawDate) ? rawDate : today
  const branchFilter = params.get('sucursal') ?? ''
  const staffFilter = params.get('tecnico') ?? ''
  const [showClosed, setShowClosed] = useState(true)
  const isPhone = useMediaQuery(PHONE_QUERY)

  const range = viewRange(view, date)
  const appointments = useAppointments({ from: range.from, to: range.to })
  const staff = useStaff()
  const branches = useBranches()
  const schedules = useSchedules()
  const timeOff = useTimeOff()

  // Alta pedida por enlace (`?nuevo=cita&paciente=…`), p. ej. la próxima cita tras una atención.
  const urlDraft = useMemo<AppointmentDraft | null>(
    () =>
      canWrite && params.get('nuevo') === 'cita'
        ? {
            patientId: params.get('paciente'),
            serviceId: params.get('servicio'),
            staffId: params.get('tecnico_cita'),
            branchId: params.get('sucursal_cita'),
            followUp: params.get('seguimiento') === '1',
          }
        : null,
    [params, canWrite],
  )
  const [localDraft, setDraft] = useState<AppointmentDraft | null>(null)
  const draft = localDraft ?? urlDraft
  const [rescheduling, setRescheduling] = useState<Appointment | null>(null)
  const selectedId = params.get('cita')

  const update = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === '') p.delete(k)
      else p.set(k, v)
    }
    setParams(p, { replace: true })
  }
  const closeNew = () => {
    setDraft(null)
    if (params.get('nuevo'))
      update({
        nuevo: null,
        paciente: null,
        servicio: null,
        seguimiento: null,
        tecnico_cita: null,
        sucursal_cita: null,
      })
  }

  const technicians = (staff.data ?? []).filter((s) => s.isActive && s.isTechnician)
  const visibleTechs = staffFilter ? technicians.filter((t) => t.id === staffFilter) : technicians
  const activeBranches = (branches.data ?? []).filter((b) => b.isActive)
  const list = (appointments.data ?? []).filter(
    (a) =>
      (!branchFilter || a.branchId === branchFilter) &&
      (!staffFilter || a.staffId === staffFilter) &&
      (showClosed || ACTIVE.has(a.status)),
  )
  const selected = selectedId ? ((appointments.data ?? []).find((a) => a.id === selectedId) ?? null) : null
  const loading = appointments.isPending || staff.isPending || schedules.isPending

  const counts = {
    total: list.filter((a) => ACTIVE.has(a.status)).length,
    pendientes: list.filter((a) => a.status === 'programada').length,
    atendidas: list.filter((a) => a.status === 'finalizada').length,
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={module.label}
        actions={
          canWrite && (
            <Button
              icon={<CalendarPlus className="size-4" />}
              onClick={() =>
                setDraft({
                  branchId: branchFilter || null,
                  staffId: staffFilter || null,
                  dateKey: date >= today ? date : today,
                })
              }
            >
              Nueva cita
            </Button>
          )
        }
      />

      <div className={canWrite ? 'grid gap-6 2xl:grid-cols-[minmax(0,1fr)_22rem]' : 'grid gap-6'}>
        <Card className="min-w-0 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3 md:px-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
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
                className="lg:ml-auto"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeBranches.length > 1 && (
                <select
                  aria-label="Filtrar por sucursal"
                  value={branchFilter}
                  onChange={(e) => update({ sucursal: e.target.value })}
                  className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm"
                >
                  <option value="">Todas las sucursales</option>
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
              {(technicians.length > 1 || staffFilter) && (
                <select
                  aria-label="Filtrar por técnico"
                  value={staffFilter}
                  onChange={(e) => update({ tecnico: e.target.value })}
                  className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm"
                >
                  <option value="">Todos los técnicos</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              )}
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={showClosed}
                  onChange={(e) => setShowClosed(e.target.checked)}
                  className="size-4 accent-teal-700"
                />
                Mostrar canceladas e inasistencias
              </label>
              <p className="ml-auto text-xs text-ink-500" data-testid="agenda-resumen">
                {counts.total} cita(s) · {counts.pendientes} sin confirmar · {counts.atendidas} atendida(s)
              </p>
            </div>
          </div>

          {appointments.isError ? (
            <EmptyState
              compact
              title="No se pudo cargar la agenda"
              description={toAppError(appointments.error).message}
              actions={
                <Button size="sm" variant="secondary" onClick={() => appointments.refetch()}>
                  Reintentar
                </Button>
              }
            />
          ) : loading ? (
            <TableSkeleton rows={8} />
          ) : technicians.length === 0 ? (
            <EmptyState
              icon={<UserRoundCog className="size-6" />}
              title="No hay técnicos activos"
              description="La agenda muestra una columna por técnico. Marque al personal que atiende como técnico en Personal."
              actions={
                <Link to="/personal" className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline">
                  Ir a Personal
                </Link>
              }
            />
          ) : view === 'dia' && isPhone ? (
            <DayList date={date} appointments={list} onOpen={(id) => update({ cita: id })} />
          ) : view === 'dia' ? (
            <DayView
              date={date}
              today={today}
              technicians={visibleTechs}
              appointments={list}
              schedules={schedules.data ?? []}
              timeOff={timeOff.data ?? []}
              branchId={branchFilter}
              onOpen={(id) => update({ cita: id })}
              onNew={canWrite ? (d) => setDraft(d) : undefined}
            />
          ) : view === 'semana' ? (
            <WeekView
              days={range.days}
              today={today}
              appointments={list}
              onOpen={(id) => update({ cita: id })}
              onPickDay={(d) => update({ fecha: d, vista: 'dia' })}
            />
          ) : (
            <MonthView
              date={date}
              today={today}
              appointments={list}
              onPick={(d) => update({ fecha: d, vista: 'dia' })}
            />
          )}
          <Legend />
        </Card>

        {/* Los recordatorios son contacto con el paciente: solo quien gestiona la agenda. */}
        {canWrite && <RemindersPanel onOpen={(id) => update({ cita: id })} />}
      </div>

      <AppointmentDialog
        open={draft !== null || rescheduling !== null}
        appointment={rescheduling}
        draft={draft}
        onClose={() => {
          closeNew()
          setRescheduling(null)
        }}
        onSaved={(id) =>
          update({
            cita: id,
            nuevo: null,
            paciente: null,
            servicio: null,
            seguimiento: null,
            tecnico_cita: null,
            sucursal_cita: null,
          })
        }
      />
      <AppointmentDetail
        appointment={rescheduling ? null : selected}
        onClose={() => update({ cita: null })}
        onReschedule={(a) => setRescheduling(a)}
      />
      {selectedId && !selected && appointments.data && <MissingSelection onClear={() => update({ cita: null })} />}
    </div>
  )
}

/** Cita fuera del rango visible: se busca por fecha desde el enlace. */
function MissingSelection({ onClear }: { onClear: () => void }) {
  return (
    <p className="text-sm text-ink-500">
      La cita seleccionada no está en este rango.{' '}
      <button type="button" className="font-medium text-teal-700 hover:underline" onClick={onClear}>
        Quitar selección
      </button>
    </p>
  )
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-5 py-3 text-xs text-ink-600">
      {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[]).map((s) => (
        <span key={s} className="flex items-center gap-1.5">
          <span aria-hidden className={cn('inline-block size-3 rounded border-l-4', STATUS_BLOCK[s])} />
          {STATUS_LABELS[s]}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block size-3 rounded bg-hatch" /> Fuera de jornada o descanso
      </span>
    </div>
  )
}

// ─────────────────────────────────────────────── Vista diaria en teléfono (lista)
function DayList({
  date,
  appointments,
  onOpen,
}: {
  date: string
  appointments: Appointment[]
  onOpen: (id: string) => void
}) {
  const items = appointments
    .filter((a) => clinicParts(a.startsAt).dateKey === date)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  if (items.length === 0) {
    return <EmptyState compact title="No hay citas este día" description="Las citas nuevas aparecerán aquí." />
  }
  return (
    <ol className="divide-y divide-line" data-testid="agenda-lista" aria-label="Citas del día en orden">
      {items.map((a) => (
        <li key={a.id}>
          <button
            type="button"
            data-testid="cita"
            onClick={() => onOpen(a.id)}
            className={cn(
              'flex w-full items-center gap-3 border-l-4 px-4 py-3 text-left transition-colors hover:bg-ink-50/70',
              STATUS_BLOCK[a.status],
            )}
          >
            <span className="w-14 shrink-0 text-sm font-semibold text-ink-900 tabular-nums">
              {clinicTime(a.startsAt)}
              <span className="block text-xs font-normal text-ink-500">{clinicTime(a.endsAt)}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-ink-900">{a.patientName}</span>
              <span className="block truncate text-sm text-ink-600">
                {a.serviceName} · {a.staffName}
              </span>
              <span className="mt-1 block">
                <AppointmentStatusBadge status={a.status} />
              </span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-400" />
          </button>
        </li>
      ))}
    </ol>
  )
}

// ───────────────────────────────────────────────────────────── Vista diaria
function hourBounds(appointments: Appointment[], windows: { start: number; end: number }[]) {
  let start = 7 * 60
  let end = 20 * 60
  for (const w of windows) {
    start = Math.min(start, w.start)
    end = Math.max(end, w.end)
  }
  for (const a of appointments) {
    start = Math.min(start, minuteOf(a.startsAt))
    const e = clinicParts(a.endsAt)
    end = Math.max(end, e.minutes === 0 ? 1440 : e.minutes)
  }
  return { startHour: Math.floor(start / 60), endHour: Math.min(24, Math.ceil(end / 60)) }
}

function DayView({
  date,
  today,
  technicians,
  appointments,
  schedules,
  timeOff,
  branchId,
  onOpen,
  onNew,
}: {
  date: string
  today: string
  technicians: StaffMember[]
  appointments: Appointment[]
  schedules: ScheduleBlock[]
  timeOff: TimeOff[]
  branchId: string
  onOpen: (id: string) => void
  onNew?: (draft: AppointmentDraft) => void
}) {
  const now = useNow(60_000)
  const weekday = weekdayOfKey(date)
  const dayAppts = appointments.filter((a) => clinicParts(a.startsAt).dateKey === date)
  const windowsByTech = new Map(
    technicians.map((t) => [
      t.id,
      workWindows(schedules, t.id, weekday).filter((w) => !branchId || w.branchId === branchId),
    ]),
  )
  const { startHour, endHour } = hourBounds(dayAppts, [...windowsByTech.values()].flat())
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i)
  const top = (minutes: number) => ((minutes - startHour * 60) / 60) * HOUR_PX
  const height = hours.length * HOUR_PX
  const nowParts = clinicParts(new Date(now))
  const dayStart = new Date(`${date}T00:00:00-06:00`).getTime()
  const dayEnd = dayStart + 86_400_000

  if (technicians.length === 0) {
    return <EmptyState compact title="Sin técnicos para el filtro" description="Ajuste el filtro de técnico." />
  }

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
        style={{ gridTemplateColumns: `3.5rem repeat(${technicians.length}, minmax(11rem, 1fr))` }}
      >
        <div className="sticky left-0 z-20 border-b border-line bg-surface" />
        {technicians.map((t) => {
          const windows = windowsByTech.get(t.id) ?? []
          return (
            <div key={t.id} className="border-b border-l border-line bg-ink-50/60 px-3 py-2">
              <p className="truncate text-sm font-semibold text-ink-800">{t.fullName}</p>
              <p className="text-xs text-ink-500 tabular-nums">
                {windows.length
                  ? windows.map((w) => `${fmt(w.start)}–${fmt(w.end)}`).join(' · ')
                  : 'Sin jornada este día'}
              </p>
            </div>
          )
        })}

        <div className="sticky left-0 z-20 bg-surface" style={{ height }}>
          {hours.map((h) => (
            <div key={h} className="h-14 border-b border-line px-1.5 pt-1 text-right">
              <span className="text-xs text-ink-500 tabular-nums">{`${String(h).padStart(2, '0')}:00`}</span>
            </div>
          ))}
        </div>

        {technicians.map((t) => {
          const windows = windowsByTech.get(t.id) ?? []
          const mine = dayAppts.filter((a) => a.staffId === t.id)
          const placed = layoutLanes(
            mine,
            (a) => minuteOf(a.startsAt),
            (a) => minuteOf(a.endsAt) || 1440,
          )
          const absences = timeOff.filter(
            (x) =>
              x.staffId === t.id && new Date(x.startsAt).getTime() < dayEnd && new Date(x.endsAt).getTime() > dayStart,
          )
          const pick = (e: MouseEvent<HTMLButtonElement>) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const minutes =
              e.detail === 0
                ? (windows[0]?.start ?? startHour * 60)
                : floorTo(startHour * 60 + ((e.clientY - rect.top) / HOUR_PX) * 60, 15)
            const window = windows.find((w) => w.start <= minutes && w.end > minutes) ?? windows[0]
            onNew?.({
              staffId: t.id,
              branchId: branchId || window?.branchId || null,
              dateKey: date,
              time: date >= today ? fmt(minutes) : undefined,
            })
          }
          return (
            <div
              key={t.id}
              className="relative border-l border-line bg-hatch"
              style={{ height }}
              data-testid={`columna-${t.fullName}`}
            >
              {/* Jornada (fondo claro) y descanso */}
              {windows.map((w, i) => (
                <div key={i} aria-hidden>
                  <div
                    className="absolute inset-x-0 bg-surface"
                    style={{ top: top(w.start), height: top(w.end) - top(w.start) }}
                  />
                  {w.breakStart !== null && w.breakEnd !== null && (
                    <div
                      className="absolute inset-x-0 bg-hatch"
                      style={{ top: top(w.breakStart), height: top(w.breakEnd) - top(w.breakStart) }}
                    />
                  )}
                </div>
              ))}
              {/* Líneas de hora */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, var(--color-line) ${HOUR_PX - 1}px, var(--color-line) ${HOUR_PX}px)`,
                }}
              />
              {onNew && (
                <button
                  type="button"
                  onClick={pick}
                  aria-label={`Nueva cita con ${t.fullName}`}
                  className="absolute inset-0 cursor-copy focus-visible:outline-2 focus-visible:outline-teal-500"
                />
              )}
              {absences.map((x) => {
                const s = Math.max(new Date(x.startsAt).getTime(), dayStart)
                const e = Math.min(new Date(x.endsAt).getTime(), dayEnd)
                const sm = clinicParts(new Date(s)).minutes
                const em = e >= dayEnd ? 1440 : clinicParts(new Date(e)).minutes
                return (
                  <div
                    key={x.id}
                    className="pointer-events-none absolute inset-x-1 flex items-start rounded-md border border-dashed border-rose-300 bg-rose-50/80 px-2 py-1 text-xs font-medium text-rose-700"
                    style={{ top: Math.max(0, top(sm)), height: Math.max(18, top(em) - Math.max(0, top(sm))) }}
                  >
                    Ausencia · {x.kind}
                  </div>
                )
              })}
              {placed.map(({ item: a, lane, lanes }) => {
                const s = minuteOf(a.startsAt)
                const e = minuteOf(a.endsAt) || 1440
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpen(a.id)}
                    data-testid="cita"
                    className={cn(
                      'absolute z-10 overflow-hidden rounded-md border border-l-4 px-2 py-1 text-left text-xs shadow-card transition-shadow hover:shadow-pop focus-visible:outline-2 focus-visible:outline-teal-500',
                      STATUS_BLOCK[a.status],
                    )}
                    style={{
                      top: top(s) + 1,
                      height: Math.max(22, top(e) - top(s) - 2),
                      left: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                    }}
                  >
                    <span className="block font-semibold text-ink-900 tabular-nums">
                      {clinicTime(a.startsAt)}–{clinicTime(a.endsAt)}
                    </span>
                    <span className="block truncate font-medium text-ink-900">{a.patientName}</span>
                    <span className="block truncate text-ink-600">{a.serviceName}</span>
                    <span className="sr-only">, {STATUS_LABELS[a.status]}</span>
                  </button>
                )
              })}
              {date === nowParts.dateKey && nowParts.minutes >= startHour * 60 && nowParts.minutes <= endHour * 60 && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-rose-700"
                  style={{ top: top(nowParts.minutes) }}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const fmt = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`

// ───────────────────────────────────────────────────────────── Vista semanal
function WeekView({
  days,
  today,
  appointments,
  onOpen,
  onPickDay,
}: {
  days: string[]
  today: string
  appointments: Appointment[]
  onOpen: (id: string) => void
  onPickDay: (d: string) => void
}) {
  const byDay = new Map(days.map((d) => [d, appointments.filter((a) => clinicParts(a.startsAt).dateKey === d)]))
  const { startHour, endHour } = hourBounds(appointments, [])
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i)
  const px = 48
  const top = (m: number) => ((m - startHour * 60) / 60) * px
  return (
    <div
      className="overflow-x-auto"
      data-testid="agenda-week"
      tabIndex={0}
      role="region"
      aria-label="Agenda de la semana"
    >
      <div className="grid min-w-[48rem]" style={{ gridTemplateColumns: '3.5rem repeat(7, minmax(6rem, 1fr))' }}>
        <div className="border-b border-line" />
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => onPickDay(d)}
            className={cn(
              'border-b border-l border-line px-2 py-2 text-center hover:bg-teal-50/60',
              d === today && 'bg-teal-50',
            )}
          >
            <span className="sr-only">
              Ver {formatDateKey(d, { weekday: 'long', day: 'numeric', month: 'long' })}:{' '}
            </span>
            <span aria-hidden className="block text-xs text-ink-500 uppercase">
              {formatDateKey(d, { weekday: 'short' })}
            </span>
            <span
              aria-hidden
              className={cn('block font-display text-lg font-semibold', d === today ? 'text-teal-700' : 'text-ink-900')}
            >
              {formatDateKey(d, { day: 'numeric' })}
            </span>
            <span className="block text-xs text-ink-500">
              {(byDay.get(d) ?? []).filter((a) => ACTIVE.has(a.status)).length} citas
            </span>
          </button>
        ))}
        <div style={{ height: hours.length * px }}>
          {hours.map((h) => (
            <div key={h} className="border-b border-line px-1.5 pt-1 text-right" style={{ height: px }}>
              <span className="text-xs text-ink-500 tabular-nums">{`${String(h).padStart(2, '0')}:00`}</span>
            </div>
          ))}
        </div>
        {days.map((d) => {
          const placed = layoutLanes(
            byDay.get(d) ?? [],
            (a) => minuteOf(a.startsAt),
            (a) => minuteOf(a.endsAt) || 1440,
          )
          return (
            <div
              key={d}
              className={cn('relative border-l border-line', d === today && 'bg-teal-50/30')}
              style={{
                height: hours.length * px,
                backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${px - 1}px, var(--color-line) ${px - 1}px, var(--color-line) ${px}px)`,
              }}
            >
              {placed.map(({ item: a, lane, lanes }) => {
                const s = minuteOf(a.startsAt)
                const e = minuteOf(a.endsAt) || 1440
                return (
                  <button
                    key={a.id}
                    type="button"
                    data-testid="cita"
                    onClick={() => onOpen(a.id)}
                    className={cn(
                      'absolute overflow-hidden rounded border border-l-4 px-1 text-left text-[11px] leading-tight shadow-card hover:shadow-pop',
                      STATUS_BLOCK[a.status],
                    )}
                    style={{
                      top: top(s) + 1,
                      height: Math.max(18, top(e) - top(s) - 2),
                      left: `calc(${(lane / lanes) * 100}% + 1px)`,
                      width: `calc(${100 / lanes}% - 2px)`,
                    }}
                  >
                    <span className="font-semibold text-ink-900 tabular-nums">{clinicTime(a.startsAt)}</span>{' '}
                    <span className="text-ink-900">{a.patientName}</span>
                    <span className="block truncate text-ink-600">
                      <span className="sr-only">con </span>
                      {a.staffName}
                    </span>
                    <span className="sr-only">, {STATUS_LABELS[a.status]}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ───────────────────────────────────────────────────────────── Vista mensual
function MonthView({
  date,
  today,
  appointments,
  onPick,
}: {
  date: string
  today: string
  appointments: Appointment[]
  onPick: (d: string) => void
}) {
  const month = date.slice(0, 7)
  const cells = monthCells(date)
  const weekdays = cells.slice(0, 7)
  const byDay = new Map<string, Appointment[]>()
  for (const a of appointments) {
    const d = clinicParts(a.startsAt).dateKey
    byDay.set(d, [...(byDay.get(d) ?? []), a])
  }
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
          const items = (byDay.get(d) ?? []).filter((a) => ACTIVE.has(a.status))
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick(d)}
              aria-current={d === today ? 'date' : undefined}
              className={cn(
                'flex h-20 flex-col gap-0.5 overflow-hidden border-b border-l border-line p-1.5 text-left align-top transition-colors hover:bg-teal-50/60 md:h-28',
                !inMonth && 'bg-ink-50/50 text-ink-500',
              )}
            >
              <span className="sr-only">
                {formatDateKey(d, { weekday: 'long', day: 'numeric', month: 'long' })}: {items.length} citas
              </span>
              <span aria-hidden className="contents">
                <span
                  className={cn(
                    'inline-grid size-7 shrink-0 place-items-center rounded-full text-sm tabular-nums',
                    d === today && 'bg-teal-700 font-semibold text-white',
                  )}
                >
                  {formatDateKey(d, { day: 'numeric' })}
                </span>
                {items.slice(0, 3).map((a) => (
                  <span
                    key={a.id}
                    className={cn(
                      'hidden truncate rounded border-l-4 px-1 text-[11px] text-ink-900 md:block',
                      STATUS_BLOCK[a.status],
                    )}
                  >
                    {clinicTime(a.startsAt)} {a.patientName}
                  </span>
                ))}
                {items.length > 0 && (
                  <span className="text-[11px] font-medium text-teal-800 md:hidden">{items.length} cita(s)</span>
                )}
                {items.length > 3 && (
                  <span className="hidden text-[11px] font-medium text-teal-800 md:block">+{items.length - 3} más</span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
