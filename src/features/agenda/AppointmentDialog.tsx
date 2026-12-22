import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Clock, UserPlus, XCircle } from 'lucide-react'
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField, TextareaField } from '@/components/ui/Field'
import { SearchInput } from '@/components/ui/SearchInput'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import {
  queryKeys,
  useAppointments,
  useBranches,
  usePatients,
  useSchedules,
  useServices,
  useStaff,
  useTimeOff,
} from '@/data/queries'
import { addMinutes, clinicInstant, clinicParts, clinicTime, durationMinutes, weekdayOfKey } from '@/lib/clinic-time'
import { cn } from '@/lib/cn'
import { useNow } from '@/lib/useNow'
import { addDays, clinicDateKey } from '@/lib/format'
import type { Appointment, AppointmentChannel, AvailabilityIssue } from '@/types/domain'
import { PatientEditor } from '../patients/PatientEditor'
import { patientMatches } from '../patients/search'
import { freeSlots } from './availability'
import { CHANNEL_LABELS } from './status-style'

export interface AppointmentDraft {
  patientId?: string | null
  serviceId?: string | null
  staffId?: string | null
  branchId?: string | null
  dateKey?: string
  time?: string
  /** Cita de seguimiento de una atención: los datos precargados se pueden cambiar. */
  followUp?: boolean
}

function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Respaldo RFC 4122 v4 para contextos sin randomUUID.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * Alta de cita (`appointment` = null) o reprogramación. La disponibilidad la valida
 * PostgreSQL en vivo (`appointment_issues`) y otra vez, con bloqueo, al guardar.
 */
export function AppointmentDialog({
  open,
  appointment,
  draft,
  onClose,
  onSaved,
}: {
  open: boolean
  appointment: Appointment | null
  draft: AppointmentDraft | null
  onClose: () => void
  onSaved?: (id: string) => void
}) {
  const formId = useId()
  const [saving, setSaving] = useState(false)
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={appointment ? 'Reprogramar cita' : draft?.followUp ? 'Próxima cita de seguimiento' : 'Nueva cita'}
      description={
        appointment
          ? `${appointment.patientName} · ${appointment.serviceName}. Se mueve esta misma cita: vuelve a «Programada» y se recalculan sus recordatorios.`
          : draft?.followUp
            ? 'Es una cita nueva; la atención anterior queda en el historial. Paciente, servicio y técnico vienen precargados y puede cambiarlos.'
            : 'Al guardar se comprueba que el técnico esté libre, también frente a otros equipos conectados.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {appointment ? 'Reprogramar' : 'Agendar'}
          </Button>
        </>
      }
    >
      {open && (
        <AppointmentForm
          key={appointment?.id ?? 'new'}
          formId={formId}
          appointment={appointment}
          draft={draft}
          onSaving={setSaving}
          onDone={(id) => {
            onSaved?.(id)
            onClose()
          }}
        />
      )}
    </Dialog>
  )
}

function AppointmentForm({
  formId,
  appointment,
  draft,
  onSaving,
  onDone,
}: {
  formId: string
  appointment: Appointment | null
  draft: AppointmentDraft | null
  onSaving: (saving: boolean) => void
  onDone: (id: string) => void
}) {
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const patients = usePatients()
  const services = useServices()
  const staff = useStaff()
  const branches = useBranches()
  const schedules = useSchedules()
  const timeOff = useTimeOff()
  const [requestId] = useState(newRequestId)

  const start = appointment ? clinicParts(appointment.startsAt) : null
  const [v, setV] = useState({
    patientId: appointment?.patientId ?? draft?.patientId ?? '',
    serviceId: appointment?.serviceId ?? draft?.serviceId ?? '',
    staffId: appointment?.staffId ?? draft?.staffId ?? '',
    branchId: appointment?.branchId ?? draft?.branchId ?? '',
    dateKey: start?.dateKey ?? draft?.dateKey ?? clinicDateKey(),
    time: appointment ? clinicTime(appointment.startsAt) : (draft?.time ?? ''),
    /** null = duración del servicio. */
    duration: (appointment ? String(durationMinutes(appointment.startsAt, appointment.endsAt)) : null) as string | null,
    channel: (appointment?.channel ?? 'presencial') as AppointmentChannel,
    notes: appointment?.notes ?? '',
    reason: '',
  })
  const set = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }))
  /** El sobreturno aceptado vale solo para la combinación verificada. */
  const [forcedFor, setForcedFor] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [patientSearch, setPatientSearch] = useState('')
  const [creatingPatient, setCreatingPatient] = useState(false)
  /** Duración, canal y notas: opciones que rara vez cambian, a la vista solo cuando se piden. */
  const [moreOptions, setMoreOptions] = useState(false)

  const activeBranches = (branches.data ?? []).filter((b) => b.isActive)
  const technicians = (staff.data ?? []).filter((s) => s.isActive && s.isTechnician)
  const activeServices = (services.data ?? []).filter((s) => s.isActive)
  const service = activeServices.find((s) => s.id === v.serviceId)
  const enabledTechs = service ? technicians.filter((t) => service.staffIds.includes(t.id)) : technicians

  // Valores efectivos: se derivan de los catálogos sin efectos (sucursal única, técnico único
  // habilitado, duración del servicio).
  const staffAllowed = !service || appointment !== null || service.staffIds.includes(v.staffId)
  const staffId =
    v.staffId && staffAllowed ? v.staffId : enabledTechs.length === 1 && service ? enabledTechs[0]!.id : ''
  // Sucursal: la elegida; si no, la única activa o la única donde el técnico trabaja ese día.
  const workBranches = new Set(
    (schedules.data ?? [])
      .filter((b) => b.staffId === staffId && v.dateKey && b.weekday === weekdayOfKey(v.dateKey))
      .map((b) => b.branchId)
      .filter((id) => activeBranches.some((x) => x.id === id)),
  )
  const branchId =
    v.branchId ||
    (activeBranches.length === 1 ? activeBranches[0]!.id : workBranches.size === 1 ? [...workBranches][0]! : '')
  const durationText = v.duration ?? (service?.durationMinutes ? String(service.durationMinutes) : '')
  const duration = /^\d+$/.test(durationText) ? Number(durationText) : null
  // La duración sale del servicio; solo se pregunta si falta, si hay un error o si se pide.
  const showMore = moreOptions || appointment !== null || Boolean(v.notes) || v.channel !== 'presencial'
  const showDuration = showMore || Boolean(errors.duration) || (service !== undefined && !service.durationMinutes)
  const startsAt = /^\d{2}:\d{2}$/.test(v.time) && v.dateKey ? clinicInstant(v.dateKey, v.time) : null
  const endsAt = startsAt && duration ? addMinutes(startsAt, duration) : null
  const ready = Boolean(v.patientId && v.serviceId && staffId && branchId && startsAt && endsAt)

  // Verificación en vivo (PostgreSQL), con espera corta para no consultar en cada tecla.
  const checkParams = ready
    ? {
        staffId,
        branchId,
        serviceId: v.serviceId,
        patientId: v.patientId,
        startsAt: startsAt!,
        endsAt: endsAt!,
        excludeId: appointment?.id ?? null,
      }
    : null
  const [debounced, setDebounced] = useState(checkParams)
  const checkKey = JSON.stringify(checkParams)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(checkKey === 'null' ? null : JSON.parse(checkKey)), 300)
    return () => clearTimeout(t)
  }, [checkKey])
  const check = useQuery({
    queryKey: ['agenda', 'check', debounced],
    queryFn: () => g.agenda.check(debounced!),
    enabled: debounced !== null,
    staleTime: 0,
  })
  const issues: AvailabilityIssue[] = check.data ?? []
  const blocking = issues.filter((i) => i.blocking)
  const warnings = issues.filter((i) => !i.blocking)
  const force = forcedFor === checkKey
  const setForce = (on: boolean) => setForcedFor(on ? checkKey : null)

  // Horarios libres del técnico ese día (sugerencias; la validación final es de la base).
  const dayRange = useMemo(
    () => ({ from: clinicInstant(v.dateKey, '00:00'), to: clinicInstant(addDays(v.dateKey, 1), '00:00') }),
    [v.dateKey],
  )
  const dayAppointments = useAppointments(dayRange)
  const now = useNow()
  const slots = (() => {
    if (!staffId || !branchId || !duration || !schedules.data) return []
    return freeSlots(
      {
        schedules: schedules.data,
        timeOff: timeOff.data ?? [],
        appointments: (dayAppointments.data ?? []).filter((a) => a.id !== appointment?.id),
      },
      { staffId, branchId, dateKey: v.dateKey, duration, notBefore: new Date(now).toISOString() },
    )
  })()

  const patientOptions = useMemo(() => {
    const list = (patients.data ?? []).filter((p) => p.isActive)
    if (!patientSearch.trim()) return list.slice(0, 8)
    return list.filter((p) => patientMatches(p, patientSearch)).slice(0, 8)
  }, [patients.data, patientSearch])
  const selectedPatient = patients.data?.find((p) => p.id === v.patientId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (!v.patientId) errs.patientId = 'Seleccione o registre al paciente.'
    if (!v.serviceId) errs.serviceId = 'Seleccione el servicio.'
    if (!staffId) errs.staffId = 'Seleccione el técnico.'
    if (!branchId) errs.branchId = 'Seleccione la sucursal.'
    if (!startsAt) errs.time = 'Indique la hora (HH:MM).'
    if (duration === null || duration < 5 || duration > 600) errs.duration = 'Duración entre 5 y 600 minutos.'
    if (Object.keys(errs).length) return setErrors(errs)
    setErrors({})
    if (blocking.length) return
    if (warnings.length && !force) {
      setErrors({ force: 'Confirme el sobreturno o elija otro horario.' })
      return
    }
    onSaving(true)
    try {
      let id: string
      if (appointment) {
        await g.agenda.reschedule(appointment.id, appointment.version, {
          startsAt: startsAt!,
          staffId,
          branchId,
          durationMinutes: duration!,
          reason: v.reason.trim() || null,
          force,
        })
        id = appointment.id
        toast.success('Cita reprogramada')
      } else {
        id = await g.agenda.schedule({
          patientId: v.patientId,
          serviceId: v.serviceId,
          staffId,
          branchId,
          startsAt: startsAt!,
          durationMinutes: duration,
          channel: v.channel,
          notes: v.notes.trim() || null,
          force,
          requestId,
        })
        toast.success('Cita agendada')
      }
      await qc.invalidateQueries({ queryKey: queryKeys.agenda })
      await qc.invalidateQueries({ queryKey: queryKeys.patients })
      onDone(id)
    } catch (error) {
      const err = toAppError(error)
      if (err.kind === 'needs_confirmation') setErrors({ force: err.message })
      else toast.error(err.kind === 'conflict' ? 'Horario no disponible' : 'No se guardó la cita', err.message)
      if (err.kind === 'conflict') {
        await qc.invalidateQueries({ queryKey: queryKeys.agenda })
      }
    } finally {
      onSaving(false)
    }
  }

  return (
    <>
      <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {/* Paciente */}
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1.5 text-sm font-medium text-ink-800">
            Paciente
            <span className="ml-0.5 text-rose-700" aria-hidden>
              *
            </span>
          </legend>
          {appointment ? (
            <p className="text-sm text-ink-900">{appointment.patientName}</p>
          ) : selectedPatient ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2">
              <span className="text-sm">
                <span className="font-medium text-ink-900">{selectedPatient.fullName}</span>{' '}
                <span className="text-ink-500 tabular-nums">
                  {selectedPatient.code}
                  {selectedPatient.phone ? ` · ${selectedPatient.phone}` : ''}
                </span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => set({ patientId: '' })}>
                Cambiar
              </Button>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <SearchInput
                  value={patientSearch}
                  onChange={setPatientSearch}
                  label="Buscar paciente"
                  placeholder="Nombre, teléfono o código…"
                  className="flex-1"
                />
                <Button
                  variant="secondary"
                  icon={<UserPlus className="size-4" />}
                  onClick={() => setCreatingPatient(true)}
                >
                  Nuevo
                </Button>
              </div>
              <ul className="max-h-44 overflow-y-auto rounded-lg border border-line" aria-label="Pacientes encontrados">
                {patientOptions.length === 0 ? (
                  <li className="px-3 py-2 text-sm text-ink-500">
                    Sin coincidencias. Registre al paciente con «Nuevo».
                  </li>
                ) : (
                  patientOptions.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => set({ patientId: p.id })}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-ink-50"
                      >
                        <span className="font-medium text-ink-900">{p.fullName}</span>
                        <span className="text-xs text-ink-500 tabular-nums">{p.phone ?? p.code}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
              {errors.patientId && <p className="text-xs font-medium text-rose-700">{errors.patientId}</p>}
            </>
          )}
        </fieldset>

        {appointment ? (
          <p className="text-sm sm:col-span-2">
            <span className="text-ink-500">Servicio:</span>{' '}
            <span className="text-ink-900">{appointment.serviceName}</span>
          </p>
        ) : (
          <SelectField
            label="Servicio"
            required
            value={v.serviceId}
            onChange={(e) => set({ serviceId: e.target.value, duration: null })}
            error={errors.serviceId}
            containerClassName="sm:col-span-2"
          >
            <option value="">Seleccione…</option>
            {activeServices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.durationMinutes ? ` · ${s.durationMinutes} min` : ' · sin duración'}
              </option>
            ))}
          </SelectField>
        )}

        <SelectField
          label="Técnico"
          required
          value={staffId}
          onChange={(e) => set({ staffId: e.target.value })}
          error={errors.staffId}
          hint={
            service && enabledTechs.length === 0
              ? 'Ningún técnico habilitado para este servicio (Servicios).'
              : undefined
          }
        >
          <option value="">Seleccione…</option>
          {(appointment || !service ? technicians : enabledTechs).map((t) => (
            <option key={t.id} value={t.id}>
              {t.fullName}
            </option>
          ))}
        </SelectField>
        {/* Con una sola sucursal activa se asigna sola y no se pregunta. */}
        {!(activeBranches.length === 1 && branchId === activeBranches[0]!.id) && (
          <SelectField
            label="Sucursal"
            required
            value={branchId}
            onChange={(e) => set({ branchId: e.target.value })}
            error={errors.branchId}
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
          label="Fecha"
          type="date"
          required
          min={clinicDateKey()}
          value={v.dateKey}
          onChange={(e) => set({ dateKey: e.target.value })}
        />
        <div className={cn('grid gap-3', showDuration && 'grid-cols-2')}>
          <InputField
            label="Hora"
            type="time"
            step={300}
            required
            value={v.time}
            onChange={(e) => set({ time: e.target.value })}
            error={errors.time}
          />
          {showDuration && (
            <InputField
              label="Duración (min)"
              inputMode="numeric"
              required
              value={durationText}
              onChange={(e) => set({ duration: e.target.value.replace(/\D/g, '') })}
              error={errors.duration}
              hint={service && !service.durationMinutes ? 'El servicio no tiene duración.' : undefined}
            />
          )}
        </div>

        {staffId && branchId && duration ? (
          <div className="sm:col-span-2">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-600">
              <Clock className="size-3.5" aria-hidden /> Horarios libres del técnico ese día
            </p>
            {slots.length === 0 ? (
              <p className="text-xs text-ink-500">
                Sin horarios libres en su jornada para esta sucursal (revise jornadas en Personal).
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Horarios libres">
                {slots.map((iso) => {
                  const t = clinicTime(iso)
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => set({ time: t })}
                      aria-pressed={v.time === t}
                      className={cn(
                        'h-9 rounded-lg border px-3 text-sm tabular-nums transition-colors',
                        v.time === t
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-line-strong bg-surface text-ink-800 hover:border-teal-400',
                      )}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ) : null}

        {!showMore && (
          <button
            type="button"
            onClick={() => setMoreOptions(true)}
            className="justify-self-start text-sm font-medium text-teal-700 hover:underline sm:col-span-2"
          >
            Más opciones (duración, canal y notas)
          </button>
        )}
        {showMore && !appointment && (
          <SelectField
            label="Canal"
            value={v.channel}
            onChange={(e) => set({ channel: e.target.value as AppointmentChannel })}
          >
            {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        {appointment ? (
          <InputField
            label="Motivo de la reprogramación"
            value={v.reason}
            onChange={(e) => set({ reason: e.target.value })}
            containerClassName="sm:col-span-2"
            hint="Queda en el historial de la cita."
          />
        ) : (
          showMore && (
            <TextareaField
              label="Notas"
              value={v.notes}
              onChange={(e) => set({ notes: e.target.value })}
              maxLength={1000}
            />
          )
        )}

        <div className="sm:col-span-2" aria-live="polite">
          <AvailabilityPanel
            ready={ready}
            checking={check.isFetching || checkKey !== JSON.stringify(debounced)}
            error={check.isError ? toAppError(check.error).message : null}
            blocking={blocking}
            warnings={warnings}
            force={force}
            onForce={setForce}
            forceError={errors.force}
          />
        </div>
      </form>
      <PatientEditor
        open={creatingPatient}
        patient={null}
        initialName={patientSearch.trim() && !/\d/.test(patientSearch) ? patientSearch.trim() : undefined}
        onClose={() => setCreatingPatient(false)}
        onSaved={(id) => set({ patientId: id })}
      />
    </>
  )
}

function AvailabilityPanel({
  ready,
  checking,
  error,
  blocking,
  warnings,
  force,
  onForce,
  forceError,
}: {
  ready: boolean
  checking: boolean
  error: string | null
  blocking: AvailabilityIssue[]
  warnings: AvailabilityIssue[]
  force: boolean
  onForce: (v: boolean) => void
  forceError?: string
}) {
  if (!ready) return <p className="text-xs text-ink-500">Complete los datos para verificar la disponibilidad.</p>
  if (checking) return <p className="text-xs text-ink-500">Verificando disponibilidad…</p>
  if (error) return <p className="text-xs font-medium text-rose-700">{error}</p>
  if (!blocking.length && !warnings.length) {
    return (
      <p className="flex items-center gap-1.5 text-sm font-medium text-leaf-700" data-testid="disponible">
        <CheckCircle2 className="size-4" aria-hidden /> Horario disponible
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {blocking.map((i) => (
        <p
          key={i.code}
          className="flex items-start gap-1.5 text-sm font-medium text-rose-700"
          data-testid="no-disponible"
        >
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {i.message}
        </p>
      ))}
      {warnings.map((i) => (
        <p key={i.code} className="flex items-start gap-1.5 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {i.message}
        </p>
      ))}
      {!blocking.length && warnings.length > 0 && (
        <label className="flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-sm text-ink-800">
          <input
            type="checkbox"
            checked={force}
            onChange={(e) => onForce(e.target.checked)}
            className="mt-0.5 size-4 accent-teal-700"
          />
          <span>
            Agendar de todas formas (sobreturno). Queda registrado en el historial.
            {forceError && <span className="block text-xs font-medium text-rose-700">{forceError}</span>}
          </span>
        </label>
      )}
    </div>
  )
}
