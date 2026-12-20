import { describe, expect, it } from 'vitest'
import {
  emptyAgenda,
  ensureReminders,
  resyncRemindersOnSettings,
  syncReminders,
  type QaAgendaState,
  type QaAppointment,
} from './qa-agenda'

// Hallazgo 1 de la auditoría: réplica de la lógica SQL de recordatorios (datos ficticios).
const H = 3_600_000
const NOW = Date.UTC(2026, 11, 21, 12)
let seq = 0
const id = () => `r${++seq}`

function setup(hoursAhead = 48): { a: QaAgendaState; appt: QaAppointment } {
  const a = emptyAgenda()
  a.reminderSettings = { ...a.reminderSettings, enabled: true, offsetsMinutes: [1440, 120] }
  const start = new Date(NOW + hoursAhead * H).toISOString()
  const appt: QaAppointment = {
    id: 'c1',
    patientId: 'p1',
    serviceId: 's1',
    staffId: 't1',
    branchId: 'b1',
    startsAt: start,
    endsAt: new Date(NOW + (hoursAhead + 1) * H).toISOString(),
    status: 'programada',
    channel: 'telefono',
    notes: null,
    outsideSchedule: false,
    statusReason: null,
    version: 1,
    requestId: null,
  }
  a.appointments.push(appt)
  syncReminders(a, appt, undefined, NOW, id)
  return { a, appt }
}
const view = (a: QaAgendaState) =>
  a.reminders.map((r) => `${r.offsetMinutes}:${r.status}:${new Date(r.forStartsAt).getTime() - NOW}`).sort()

describe('recordatorios QA (réplica de sync_appointment_reminders)', () => {
  it('al agendar crea uno por anticipación futura', () => {
    expect(view(setup().a)).toEqual([`120:pendiente:${48 * H}`, `1440:pendiente:${48 * H}`])
    // A 3 h de la cita, el de 24 h ya venció y no se crea.
    expect(view(setup(3).a)).toEqual([`120:pendiente:${3 * H}`])
  })
  it('confirmar no anula un recordatorio vencido ni reactiva uno enviado', () => {
    const { a, appt } = setup()
    a.reminders.find((r) => r.offsetMinutes === 1440)!.status = 'enviado'
    const later = NOW + 47 * H // el de 2 h aún pendiente, el de 24 h ya venció
    appt.status = 'confirmada'
    syncReminders(a, appt, null, later, id)
    expect(view(a)).toEqual([`120:pendiente:${48 * H}`, `1440:enviado:${48 * H}`])
    expect(a.reminders).toHaveLength(2)
  })
  it('reprogramar anula los pendientes de la hora anterior y conserva el historial', () => {
    const { a, appt } = setup()
    a.reminders.find((r) => r.offsetMinutes === 1440)!.status = 'enviado'
    const before = appt.startsAt
    appt.startsAt = new Date(NOW + 72 * H).toISOString()
    syncReminders(a, appt, before, NOW, id)
    expect(view(a)).toEqual([
      `120:anulado:${48 * H}`,
      `120:pendiente:${72 * H}`,
      `1440:enviado:${48 * H}`,
      `1440:pendiente:${72 * H}`,
    ])
    // Volver a la hora original reactiva el anulado (misma identidad) y respeta el enviado.
    const mid = appt.startsAt
    appt.startsAt = before
    syncReminders(a, appt, mid, NOW, id)
    expect(view(a)).toEqual([
      `120:anulado:${72 * H}`,
      `120:pendiente:${48 * H}`,
      `1440:anulado:${72 * H}`,
      `1440:enviado:${48 * H}`,
    ])
  })
  it('cancelar anula los pendientes y no crea nuevos', () => {
    const { a, appt } = setup()
    appt.status = 'cancelada'
    syncReminders(a, appt, null, NOW, id)
    expect(view(a)).toEqual([`120:anulado:${48 * H}`, `1440:anulado:${48 * H}`])
    ensureReminders(a, appt, NOW, id)
    expect(a.reminders.every((r) => r.status === 'anulado')).toBe(true)
  })
  it('desactivar anula pendientes futuros; reactivar los restituye sin duplicar', () => {
    const { a } = setup()
    const prev = { ...a.reminderSettings }
    a.reminderSettings = { ...prev, enabled: false }
    resyncRemindersOnSettings(a, prev, NOW)
    expect(view(a)).toEqual([`120:anulado:${48 * H}`, `1440:anulado:${48 * H}`])
    const off = { ...a.reminderSettings }
    a.reminderSettings = { ...off, enabled: true, offsetsMinutes: [120] }
    resyncRemindersOnSettings(a, off, NOW)
    expect(view(a)).toEqual([`120:pendiente:${48 * H}`, `1440:anulado:${48 * H}`])
    expect(a.reminders).toHaveLength(2)
  })
})
