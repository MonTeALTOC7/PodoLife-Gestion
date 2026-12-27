import { useAuth } from '@/auth/AuthContext'
import { useState } from 'react'
import { Card } from '@/components/ui/Card'
import { InputField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useAttendanceSheet, useCommerceAction } from '@/data/queries'
import { clinicDateKey, formatDateKey } from '@/lib/format'
import type { AttendanceSheetRow, AttendanceStatus } from '@/types/operations'
import { ATTENDANCE_LABEL, ATTENDANCE_STATUSES } from './attendance'
import { payrollPeriods } from './money'

const long = (k: string) => formatDateKey(k, { weekday: 'long', day: 'numeric', month: 'long' })

/** Asistencia por día: qué le tocaba a cada persona y qué ocurrió. */
export function AttendanceSection() {
  const today = clinicDateKey()
  const canWrite = useAuth().can('payroll.write')
  const [date, setDate] = useState(today)
  const month = payrollPeriods(date.slice(0, 7)).mes
  const sheet = useAttendanceSheet({ periodStart: month.start, periodEnd: month.end })
  const toast = useToast()
  const save = useCommerceAction((g, v: Parameters<typeof g.operations.saveAttendance>[0]) =>
    g.operations.saveAttendance(v),
  )
  const set = (row: AttendanceSheetRow, status: AttendanceStatus | null) =>
    save.mutate(
      { staffId: row.staffId, date, status },
      {
        onSuccess: () => toast.success('Asistencia guardada', row.staffName),
        onError: (e) => toast.error('No se pudo guardar', toAppError(e).message),
      },
    )
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
        <InputField
          label="Día"
          type="date"
          max={today}
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <p className="text-sm text-ink-600 capitalize">{long(date)}</p>
      </div>
      <QueryState query={sheet}>
        {(rows) => (
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const entry = r.entries.find((e) => e.date === date)
              const locked = r.locked.some((l) => date >= l.from && date <= l.to)
              const count = (s: AttendanceStatus) => r.entries.filter((e) => e.status === s).length
              const others = r.entries.length - count('trabajado') - count('falta')
              return (
                <li key={r.staffId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{r.staffName}</p>
                    <p className="text-xs text-ink-500">
                      {r.scheduled.includes(date) ? 'Programado este día' : 'Sin horario este día'} · Mes:{' '}
                      {r.scheduled.length} programados, {count('trabajado')} trabajados, {count('falta')} faltas,{' '}
                      {others} otras
                    </p>
                  </div>
                  <select
                    aria-label={`Asistencia de ${r.staffName}`}
                    className="h-10 rounded-lg border border-line-strong bg-surface px-2 text-sm disabled:bg-ink-50"
                    value={entry?.status ?? ''}
                    disabled={!canWrite || locked || save.isPending}
                    title={locked ? 'Día incluido en una planilla aprobada' : undefined}
                    onChange={(e) => set(r, (e.target.value || null) as AttendanceStatus | null)}
                  >
                    <option value="">Sin anotar</option>
                    {ATTENDANCE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {ATTENDANCE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </li>
              )
            })}
            {rows.length === 0 && <li className="px-4 py-4 text-sm text-ink-500">No hay personal activo.</li>}
          </ul>
        )}
      </QueryState>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-500">
        La asistencia informa la planilla; los días que se pagan se confirman al calcularla. Las faltas no se descuentan
        automáticamente.
      </p>
    </Card>
  )
}
