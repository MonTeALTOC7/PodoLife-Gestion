import type { AttendanceCounts, AttendanceStatus } from '@/types/operations'

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  trabajado: 'Trabajado',
  falta: 'Falta',
  permiso_con_goce: 'Permiso con goce',
  permiso_sin_goce: 'Permiso sin goce',
  incapacidad: 'Incapacidad',
  vacaciones: 'Vacaciones',
  feriado: 'Feriado',
  descanso: 'Descanso',
}

export const ATTENDANCE_STATUSES = Object.keys(ATTENDANCE_LABEL) as AttendanceStatus[]

/** «24 programados · 20 trabajados · 1 falta». */
export function attendanceSummary(counts: AttendanceCounts): string {
  const parts = [`Programados ${counts.scheduled}`]
  for (const s of ATTENDANCE_STATUSES) if (counts[s]) parts.push(`${ATTENDANCE_LABEL[s]} ${counts[s]}`)
  if (parts.length === 1) parts.push('sin asistencia anotada')
  return parts.join(' · ')
}
