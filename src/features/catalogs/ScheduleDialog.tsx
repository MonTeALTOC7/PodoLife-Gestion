import { useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { queryKeys, useBranches, useSchedules, useTimeOff } from '@/data/queries'
import { WEEKDAY_LABELS, clinicInstant, clinicParts, clinicTime } from '@/lib/clinic-time'
import { addDays, clinicDateKey, formatDateKey } from '@/lib/format'
import type { Appointment, ScheduleBlockInput, StaffMember, TimeOffKind } from '@/types/domain'

const KIND_LABELS: Record<TimeOffKind, string> = {
  vacaciones: 'Vacaciones',
  permiso: 'Permiso',
  incapacidad: 'Incapacidad',
  capacitacion: 'Capacitación',
  otro: 'Otro',
}

/**
 * Jornadas semanales (con descanso) por sucursal y ausencias de un técnico. La base de datos
 * impide jornadas superpuestas; las ausencias bloquean la agenda en su rango.
 */
export function ScheduleDialog({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  return (
    <Dialog
      open={member !== null}
      onClose={onClose}
      size="lg"
      title={member ? `Horario de ${member.fullName}` : 'Horario'}
      description="La agenda solo ofrece horarios dentro de la jornada, fuera del descanso y sin ausencias."
    >
      {member && <ScheduleBody key={member.id} member={member} />}
    </Dialog>
  )
}

function useRun() {
  const qc = useQueryClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<unknown>, success: string, keys: readonly (readonly string[])[]) => {
    setBusy(true)
    try {
      await action()
      toast.success(success)
      await Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })))
      return true
    } catch (error) {
      toast.error('No se guardó', toAppError(error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

function ScheduleBody({ member }: { member: StaffMember }) {
  const g = useGateway()
  const schedules = useSchedules()
  const timeOff = useTimeOff()
  const branches = useBranches()
  const { busy, run } = useRun()
  const mine = (schedules.data ?? []).filter((s) => s.staffId === member.id)
  const absences = (timeOff.data ?? []).filter(
    (t) =>
      t.staffId === member.id &&
      new Date(t.endsAt).getTime() > Date.parse(clinicInstant(addDays(clinicDateKey(), -30), '00:00')),
  )
  const branchName = (id: string) => branches.data?.find((b) => b.id === id)?.name ?? '—'
  const activeBranches = (branches.data ?? []).filter((b) => b.isActive)

  const [block, setBlock] = useState({
    weekday: '1',
    branchId: '',
    startTime: '08:00',
    endTime: '17:00',
    breakStart: '12:00',
    breakEnd: '13:00',
  })
  const [blockError, setBlockError] = useState<string | null>(null)

  async function addBlock(e: FormEvent) {
    e.preventDefault()
    const branchId = block.branchId || (activeBranches.length === 1 ? activeBranches[0]!.id : '')
    if (!branchId) return setBlockError('Seleccione la sucursal.')
    if (block.endTime <= block.startTime) return setBlockError('La salida debe ser posterior a la entrada.')
    const hasBreak = Boolean(block.breakStart || block.breakEnd)
    if (
      hasBreak &&
      (!block.breakStart ||
        !block.breakEnd ||
        block.breakEnd <= block.breakStart ||
        block.breakStart < block.startTime ||
        block.breakEnd > block.endTime)
    ) {
      return setBlockError('El descanso debe estar dentro de la jornada (o dejarse vacío).')
    }
    setBlockError(null)
    const input: ScheduleBlockInput = {
      staffId: member.id,
      branchId,
      weekday: Number(block.weekday),
      startTime: block.startTime,
      endTime: block.endTime,
      breakStart: hasBreak ? block.breakStart : null,
      breakEnd: hasBreak ? block.breakEnd : null,
    }
    await run(() => g.agenda.saveSchedule(null, input), 'Jornada agregada', [queryKeys.schedules])
  }

  async function copyWeekdays() {
    const source = mine.find((s) => s.weekday === 1)
    if (!source) return
    const missing = [2, 3, 4, 5].filter((d) => !mine.some((s) => s.weekday === d))
    await run(
      async () => {
        for (const weekday of missing) {
          const { id: _id, ...rest } = source
          void _id
          await g.agenda.saveSchedule(null, { ...rest, weekday })
        }
      },
      'Jornada copiada de lunes a viernes',
      [queryKeys.schedules],
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="jornadas">
        <h3 id="jornadas" className="mb-2 text-sm font-semibold text-ink-800">
          Jornada semanal
        </h3>
        {mine.length === 0 ? (
          <p className="text-sm text-ink-500">Sin jornadas: la agenda tratará cualquier hora como sobreturno.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {[...mine]
              .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime))
              .map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="w-24 font-medium text-ink-900">{WEEKDAY_LABELS[s.weekday]}</span>
                  <span className="flex-1 text-ink-700 tabular-nums">
                    {s.startTime}–{s.endTime}
                    {s.breakStart && s.breakEnd ? ` · descanso ${s.breakStart}–${s.breakEnd}` : ''}
                    {activeBranches.length > 1 && <span className="text-ink-500"> · {branchName(s.branchId)}</span>}
                  </span>
                  <IconButton
                    label={`Eliminar jornada del ${WEEKDAY_LABELS[s.weekday]}`}
                    size="sm"
                    disabled={busy}
                    onClick={() => run(() => g.agenda.removeSchedule(s.id), 'Jornada eliminada', [queryKeys.schedules])}
                  >
                    <Trash2 className="size-4" />
                  </IconButton>
                </li>
              ))}
          </ul>
        )}
        {mine.some((s) => s.weekday === 1) && [2, 3, 4, 5].some((d) => !mine.some((s) => s.weekday === d)) && (
          <Button size="sm" variant="ghost" className="mt-2" disabled={busy} onClick={copyWeekdays}>
            Copiar el lunes a los demás días hábiles
          </Button>
        )}
        <form
          onSubmit={addBlock}
          noValidate
          className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-line bg-ink-50/60 p-4 sm:grid-cols-4"
        >
          <SelectField
            label="Día"
            value={block.weekday}
            onChange={(e) => setBlock({ ...block, weekday: e.target.value })}
          >
            {Object.entries(WEEKDAY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          {activeBranches.length !== 1 && (
            <SelectField
              label="Sucursal"
              value={block.branchId || (activeBranches.length === 1 ? activeBranches[0]!.id : '')}
              onChange={(e) => setBlock({ ...block, branchId: e.target.value })}
              containerClassName="sm:col-span-3"
            >
              <option value="">Seleccione…</option>
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
          )}
          <InputField
            label="Entrada"
            type="time"
            value={block.startTime}
            onChange={(e) => setBlock({ ...block, startTime: e.target.value })}
          />
          <InputField
            label="Salida"
            type="time"
            value={block.endTime}
            onChange={(e) => setBlock({ ...block, endTime: e.target.value })}
          />
          <InputField
            label="Descanso desde"
            type="time"
            value={block.breakStart}
            onChange={(e) => setBlock({ ...block, breakStart: e.target.value })}
          />
          <InputField
            label="Descanso hasta"
            type="time"
            value={block.breakEnd}
            onChange={(e) => setBlock({ ...block, breakEnd: e.target.value })}
          />
          {blockError && <p className="col-span-2 text-sm font-medium text-rose-700 sm:col-span-4">{blockError}</p>}
          <div className="col-span-2 flex justify-end sm:col-span-4">
            <Button type="submit" size="sm" icon={<Plus className="size-4" />} loading={busy}>
              Agregar jornada
            </Button>
          </div>
        </form>
      </section>

      <TimeOffSection memberId={member.id} absences={absences} />
    </div>
  )
}

function TimeOffSection({
  memberId,
  absences,
}: {
  memberId: string
  absences: { id: string; startsAt: string; endsAt: string; kind: TimeOffKind; notes: string | null }[]
}) {
  const g = useGateway()
  const { busy, run } = useRun()
  const today = clinicDateKey()
  const [v, setV] = useState({
    kind: 'permiso' as TimeOffKind,
    fromDate: today,
    fromTime: '',
    toDate: today,
    toTime: '',
    notes: '',
  })
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<Appointment[] | null>(null)

  const range = () => {
    const startsAt = clinicInstant(v.fromDate, v.fromTime || '00:00')
    const endsAt = v.toTime ? clinicInstant(v.toDate, v.toTime) : clinicInstant(addDays(v.toDate, 1), '00:00')
    return { startsAt, endsAt }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const { startsAt, endsAt } = range()
    if (endsAt <= startsAt) return setError('El fin debe ser posterior al inicio.')
    setError(null)
    // Aviso: citas activas que quedarían dentro de la ausencia (deben reprogramarse).
    if (conflicts === null) {
      const found = (await g.agenda.appointments({ from: startsAt, to: endsAt })).filter(
        (a) => a.staffId === memberId && ['programada', 'confirmada'].includes(a.status),
      )
      if (found.length) return setConflicts(found)
    }
    const ok = await run(
      () =>
        g.agenda.saveTimeOff(null, {
          staffId: memberId,
          startsAt,
          endsAt,
          kind: v.kind,
          notes: v.notes.trim() || null,
        }),
      'Ausencia registrada',
      [queryKeys.timeOff],
    )
    if (ok) {
      setConflicts(null)
      setV({ ...v, notes: '' })
    }
  }

  return (
    <section aria-labelledby="ausencias">
      <h3 id="ausencias" className="mb-2 text-sm font-semibold text-ink-800">
        Ausencias
      </h3>
      {absences.length === 0 ? (
        <p className="text-sm text-ink-500">Sin ausencias registradas.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {absences.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-28 font-medium text-ink-900">{KIND_LABELS[t.kind]}</span>
              <span className="flex-1 text-ink-700">
                {describeRange(t.startsAt, t.endsAt)}
                {t.notes && <span className="block text-xs text-ink-500">{t.notes}</span>}
              </span>
              <IconButton
                label={`Eliminar ausencia: ${KIND_LABELS[t.kind]}`}
                size="sm"
                disabled={busy}
                onClick={() => run(() => g.agenda.removeTimeOff(t.id), 'Ausencia eliminada', [queryKeys.timeOff])}
              >
                <Trash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={submit}
        noValidate
        className="mt-3 grid gap-3 rounded-xl border border-line bg-ink-50/60 p-4 sm:grid-cols-2"
      >
        <SelectField label="Tipo" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as TimeOffKind })}>
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <InputField
          label="Nota"
          value={v.notes}
          maxLength={500}
          onChange={(e) => setV({ ...v, notes: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-2">
          <InputField
            label="Desde"
            type="date"
            value={v.fromDate}
            onChange={(e) => {
              setConflicts(null)
              setV({ ...v, fromDate: e.target.value, toDate: v.toDate < e.target.value ? e.target.value : v.toDate })
            }}
          />
          <InputField
            label="Hora inicio"
            type="time"
            value={v.fromTime}
            hint="Vacío = todo el día"
            onChange={(e) => {
              setConflicts(null)
              setV({ ...v, fromTime: e.target.value })
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <InputField
            label="Hasta"
            type="date"
            min={v.fromDate}
            value={v.toDate}
            onChange={(e) => {
              setConflicts(null)
              setV({ ...v, toDate: e.target.value })
            }}
          />
          <InputField
            label="Hora fin"
            type="time"
            value={v.toTime}
            hint="Vacío = fin del día"
            onChange={(e) => {
              setConflicts(null)
              setV({ ...v, toTime: e.target.value })
            }}
          />
        </div>
        {error && <p className="text-sm font-medium text-rose-700 sm:col-span-2">{error}</p>}
        {conflicts && (
          <div
            className="rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm text-ink-800 sm:col-span-2"
            role="alert"
          >
            <p className="font-medium text-amber-800">
              {conflicts.length} cita(s) activa(s) quedan dentro de la ausencia. Regístrela y luego reprográmelas:
            </p>
            <ul className="mt-1 list-disc pl-5">
              {conflicts.map((a) => (
                <li key={a.id}>
                  {formatDateKey(clinicParts(a.startsAt).dateKey, { day: 'numeric', month: 'short' })}{' '}
                  {clinicTime(a.startsAt)} · {a.patientName}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" size="sm" icon={<Plus className="size-4" />} loading={busy}>
            {conflicts ? 'Registrar de todas formas' : 'Registrar ausencia'}
          </Button>
        </div>
      </form>
    </section>
  )
}

function describeRange(startsAt: string, endsAt: string): string {
  const s = clinicParts(startsAt)
  const e = clinicParts(endsAt)
  const fullDays = s.minutes === 0 && e.minutes === 0
  const day = (k: string) => formatDateKey(k, { day: 'numeric', month: 'short' })
  if (fullDays) {
    const last = addDays(e.dateKey, -1)
    return last === s.dateKey ? `${day(s.dateKey)} (todo el día)` : `${day(s.dateKey)} – ${day(last)}`
  }
  return `${day(s.dateKey)} ${clinicTime(startsAt)} – ${e.dateKey === s.dateKey ? '' : `${day(e.dateKey)} `}${clinicTime(endsAt)}`
}
