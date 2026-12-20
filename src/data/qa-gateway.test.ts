import { beforeEach, describe, expect, it } from 'vitest'
import { clinicInstant } from '@/lib/clinic-time'
import { addDays, clinicDateKey, startOfWeek } from '@/lib/format'
import { AppError } from './errors'
import { QA_CREDENTIALS, QA_NO_ACCESS_EMAIL, createQaGateway } from './qa-gateway'

beforeEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

describe('fuente QA (ficticia)', () => {
  it('rechaza credenciales incorrectas y distingue administrador', async () => {
    const g = createQaGateway()
    await expect(g.auth.signIn(QA_CREDENTIALS.email, 'mal')).rejects.toBeInstanceOf(AppError)
    await g.auth.signIn(QA_NO_ACCESS_EMAIL, QA_CREDENTIALS.password)
    expect(await g.auth.isAdmin()).toBe(false)
    await g.auth.signIn(QA_CREDENTIALS.email, QA_CREDENTIALS.password)
    expect(await g.auth.isAdmin()).toBe(true)
  })
  it('impide códigos duplicados', async () => {
    const g = createQaGateway()
    await expect(
      g.branches.create({ code: 'QA-CENTRAL', name: 'Otra', address: null, phone: null, isActive: true }),
    ).rejects.toMatchObject({ kind: 'duplicate' })
  })
  it('impide eliminar sucursales con almacenes, como la base de datos', async () => {
    const g = createQaGateway()
    const [branch] = await g.branches.list()
    await expect(g.branches.remove(branch!.id)).rejects.toMatchObject({ kind: 'in_use' })
  })
  it('ofrece escenarios vacío y de error', async () => {
    window.history.replaceState(null, '', '/?qa=vacio')
    expect(await createQaGateway().catalog.services()).toEqual([])
    window.history.replaceState(null, '', '/?qa=error')
    await expect(createQaGateway().catalog.services()).rejects.toMatchObject({ kind: 'network' })
  })
  it('guardar un valor pendiente resuelve su señal, como los disparadores de la base', async () => {
    const g = createQaGateway()
    const open = async () => (await g.catalog.reviewFlags()).filter((f) => !f.resolvedAt).map((f) => f.field)
    expect(await open()).toContain('sale_price')
    const item = (await g.catalog.items()).find((i) => i.sourceKey === 'item:qa-producto-sin-precio')!
    await g.catalog.setItemPrice(item.id, 90)
    expect((await g.catalog.items()).find((i) => i.id === item.id)?.currentPrice).toBe('90.00')
    expect(await open()).not.toContain('sale_price')
    const staff = (await g.catalog.staff()).find((m) => m.sourceKey === 'staff:qa-tecnico-b')!
    expect(staff.hasBaseSalary).toBe(false)
    await g.catalog.setCompensation(staff.id, { monthlyBaseSalary: 800, salaryDayDivisor: 30 })
    expect((await g.catalog.staff()).find((m) => m.id === staff.id)?.hasBaseSalary).toBe(true)
    expect(await open()).not.toContain('monthly_base_salary')
    await g.catalog.saveCommissionRule(null, {
      name: 'Servicios demo',
      appliesTo: 'servicio',
      rate: 0.4,
      serviceId: null,
      validFrom: clinicDateKey(),
      notes: null,
      isActive: true,
    })
    expect(await open()).not.toContain('rate')
  })
  it('la propuesta inactiva de equipo se da por revisada solo al activarla', async () => {
    const g = createQaGateway()
    const open = async () => (await g.catalog.reviewFlags()).filter((f) => !f.resolvedAt).map((f) => f.field)
    const team = (await g.catalog.commissionRules()).find((r) => r.sourceKey === 'rule:equipo')!
    expect(team.isActive).toBe(false)
    const input = { ...team, rate: Number(team.rate), notes: 'Revisada' }
    await g.catalog.saveCommissionRule(team.id, { ...input, isActive: false })
    expect(await open()).toContain('activation')
    await g.catalog.saveCommissionRule(team.id, { ...input, isActive: true })
    expect(await open()).not.toContain('activation')
  })

  it('las vigencias en curso o cerradas no se modifican; las futuras sí', async () => {
    const g = createQaGateway()
    const today = clinicDateKey()
    await expect(g.catalog.setItemPrice('qa-i1', 80, addDays(today, -1))).rejects.toMatchObject({ kind: 'invalid' })
    await expect(g.catalog.removeVersion('item', 'qa-i1', '2026-06-15')).rejects.toThrow(/historial/)
    const future = addDays(today, 10)
    await g.catalog.setItemPrice('qa-i1', 82, future)
    expect((await g.catalog.versions('item', 'qa-i1')).map((v) => v.validFrom)).toEqual([future, '2026-06-15'])
    // El precio vigente sigue siendo el actual hasta que llegue la fecha.
    expect((await g.catalog.items()).find((i) => i.id === 'qa-i1')?.currentPrice).toBe('75.00')
    await g.catalog.removeVersion('item', 'qa-i1', future)
    expect(await g.catalog.versions('item', 'qa-i1')).toHaveLength(1)
  })
  it('una regla vigente no cambia su porcentaje: se registra una nueva vigencia', async () => {
    const g = createQaGateway()
    const rule = (await g.catalog.commissionRules()).find((r) => r.id === 'qa-r1')!
    const input = { ...rule, rate: 0.12 }
    await expect(g.catalog.saveCommissionRule(rule.id, input)).rejects.toThrow(/nueva vigencia/)
    const from = addDays(clinicDateKey(), 1)
    const id = await g.catalog.newCommissionVersion(rule.id, from, 0.12, null)
    const rules = await g.catalog.commissionRules()
    expect(rules.find((r) => r.id === rule.id)?.validTo).toBe(clinicDateKey())
    expect(rules.find((r) => r.id === id)).toMatchObject({ rate: '0.12', validFrom: from, validTo: null })
  })
  it('hallazgo 4: vigencia intercalada y reglas superpuestas del mismo alcance', async () => {
    const g = createQaGateway()
    const today = clinicDateKey()
    const rule = (await g.catalog.commissionRules()).find((r) => r.id === 'qa-r1')!
    const later = await g.catalog.newCommissionVersion(rule.id, addDays(today, 30), 0.15, null)
    // Intercalada entre la vigente y la futura: termina el día antes de la futura.
    const middle = await g.catalog.newCommissionVersion(rule.id, addDays(today, 10), 0.13, null)
    const byId = new Map((await g.catalog.commissionRules()).map((r) => [r.id, r]))
    expect(byId.get(rule.id)?.validTo).toBe(addDays(today, 9))
    expect(byId.get(middle)).toMatchObject({ validFrom: addDays(today, 10), validTo: addDays(today, 29) })
    expect(byId.get(later)).toMatchObject({ validFrom: addDays(today, 30), validTo: null })
    // La intercalada ya quedó cerrada: no puede extenderse por encima de la programada.
    await expect(g.catalog.newCommissionVersion(middle, addDays(today, 40), 0.14, null)).rejects.toThrow(/cerrada/)
    // Alta directa con el mismo alcance y fechas superpuestas: rechazada.
    const input = {
      name: 'Duplicada',
      appliesTo: rule.appliesTo,
      rate: 0.2,
      serviceId: rule.serviceId,
      staffId: rule.staffId,
      validFrom: addDays(today, 50),
      validTo: null,
      notes: null,
      isActive: true,
    }
    await expect(g.catalog.saveCommissionRule(null, input)).rejects.toMatchObject({ kind: 'conflict' })
    // Inactiva no compite; otro alcance (regla individual de un empleado) tampoco.
    await g.catalog.saveCommissionRule(null, { ...input, isActive: false })
    await g.catalog.saveCommissionRule(null, { ...input, staffId: 'qa-s1' })
  })
})

describe('hallazgo 5: guardado transaccional de catálogos (QA)', () => {
  const item = {
    name: 'Insumo ficticio',
    sku: 'QA-TX-1',
    kind: 'suministro' as const,
    unitCode: 'unidad',
    minStock: null,
    isActive: true,
  }
  it('un fallo intermedio no deja el artículo creado; el reintento con el mismo id no duplica', async () => {
    const g = createQaGateway()
    const draftId = 'qa-borrador-1'
    // Un suministro no admite precio de venta: falla después de crear la fila y todo se revierte.
    await expect(g.catalog.saveItem(null, item, { draftId, price: { amount: 10 } })).rejects.toMatchObject({
      kind: 'invalid',
    })
    expect((await g.catalog.items()).some((i) => i.id === draftId)).toBe(false)
    const product = { ...item, kind: 'producto' as const }
    expect(await g.catalog.saveItem(null, product, { draftId, price: { amount: 10 } })).toBe(draftId)
    expect(await g.catalog.saveItem(null, product, { draftId, price: { amount: 10 } })).toBe(draftId)
    const created = (await g.catalog.items()).filter((i) => i.sku === 'QA-TX-1')
    expect(created).toHaveLength(1)
    expect(created[0]!.currentPrice).toBe('10.00')
  })
  it('servicio con técnicos y precio, y empleado con salario, en una sola operación', async () => {
    const g = createQaGateway()
    const svc = await g.catalog.saveService(
      null,
      { name: 'Servicio TX', durationMinutes: 30, isActive: true },
      { draftId: 'qa-svc-tx', staffIds: ['qa-s1'], price: { amount: 250 } },
    )
    expect((await g.catalog.services()).find((s) => s.id === svc)).toMatchObject({
      staffIds: ['qa-s1'],
      currentPrice: '250.00',
    })
    // Salario con vigencia pasada: rechazado, y el empleado no queda creado.
    const person = { fullName: 'Persona TX', roleTitle: null, isTechnician: false, isActive: true }
    await expect(
      g.catalog.saveStaff(null, person, {
        draftId: 'qa-staff-tx',
        compensation: { monthlyBaseSalary: 1000, salaryDayDivisor: 30, validFrom: addDays(clinicDateKey(), -3) },
      }),
    ).rejects.toBeInstanceOf(AppError)
    expect((await g.catalog.staff()).some((m) => m.id === 'qa-staff-tx')).toBe(false)
  })
})

describe('agenda QA (réplica de las reglas de PostgreSQL)', () => {
  // Un lunes a más de una semana (sin citas demo): jornada demo 08:00–17:00 con descanso 12:00–13:00.
  const monday = () => addDays(startOfWeek(addDays(clinicDateKey(), 7)), 7)
  const base = () => ({
    patientId: 'qa-pt2',
    serviceId: 'qa-sv1',
    staffId: 'qa-s1',
    branchId: 'qa-b1',
    durationMinutes: null,
    channel: 'telefono' as const,
    notes: null,
    force: false,
  })

  it('agenda, es idempotente y evita solapamientos', async () => {
    const g = createQaGateway()
    const startsAt = clinicInstant(monday(), '09:00')
    const id = await g.agenda.schedule({ ...base(), startsAt, requestId: 'req-1' })
    expect(await g.agenda.schedule({ ...base(), startsAt, requestId: 'req-1' })).toBe(id)
    // Hallazgo 7: el mismo identificador con datos distintos se rechaza.
    await expect(
      g.agenda.schedule({ ...base(), startsAt: clinicInstant(monday(), '10:00'), requestId: 'req-1' }),
    ).rejects.toMatchObject({ kind: 'invalid' })
    await expect(
      g.agenda.schedule({ ...base(), patientId: 'qa-pt3', startsAt, requestId: 'req-1' }),
    ).rejects.toMatchObject({ kind: 'invalid' })
    // Reauditoría: canal, notas, sobreturno y duración explícita (aunque coincida) forman parte de la huella.
    for (const variant of [
      { channel: 'whatsapp' as const },
      { notes: 'Otra nota' },
      { force: true },
      { durationMinutes: 45 },
    ]) {
      await expect(g.agenda.schedule({ ...base(), startsAt, requestId: 'req-1', ...variant })).rejects.toMatchObject({
        kind: 'invalid',
      })
    }
    const appt = await g.agenda.appointment(id)
    expect(appt).toMatchObject({ status: 'programada', version: 1, staffName: 'Técnico Demo A' })
    expect(new Date(appt.endsAt).getTime() - new Date(appt.startsAt).getTime()).toBe(45 * 60_000)
    await expect(
      g.agenda.schedule({
        ...base(),
        patientId: 'qa-pt3',
        startsAt: clinicInstant(monday(), '09:30'),
        requestId: 'req-2',
      }),
    ).rejects.toMatchObject({ kind: 'conflict' })
    // Contigua: permitida.
    await g.agenda.schedule({
      ...base(),
      patientId: 'qa-pt3',
      startsAt: clinicInstant(monday(), '09:45'),
      requestId: 'req-3',
    })
    const reminders = await g.agenda.reminders({ from: clinicInstant(addDays(monday(), -2), '00:00'), to: startsAt })
    expect(reminders.filter((r) => r.appointmentId === id).map((r) => r.offsetMinutes)).toEqual([1440, 120])
    // Tras reprogramar, la misma solicitud sigue devolviendo la cita original.
    await g.agenda.reschedule(id, 1, {
      startsAt: clinicInstant(addDays(monday(), 7), '09:00'),
      staffId: 'qa-s1',
      branchId: 'qa-b1',
      durationMinutes: 45,
      reason: null,
      force: false,
    })
    expect(await g.agenda.schedule({ ...base(), startsAt, requestId: 'req-1', notes: '  ' })).toBe(id)
  })
  it('descanso exige confirmación; sin duración, no habilitado o en el pasado se rechaza', async () => {
    const g = createQaGateway()
    const noon = clinicInstant(monday(), '12:00')
    await expect(g.agenda.schedule({ ...base(), startsAt: noon, requestId: 'r1' })).rejects.toMatchObject({
      kind: 'needs_confirmation',
    })
    const forced = await g.agenda.schedule({ ...base(), startsAt: noon, requestId: 'r2', force: true })
    expect((await g.agenda.appointment(forced)).outsideSchedule).toBe(true)
    await expect(
      g.agenda.schedule({
        ...base(),
        serviceId: 'qa-sv2',
        startsAt: clinicInstant(monday(), '15:00'),
        requestId: 'r3',
      }),
    ).rejects.toThrow(/duración/)
    await expect(
      g.agenda.schedule({ ...base(), staffId: 'qa-s3', startsAt: clinicInstant(monday(), '15:00'), requestId: 'r4' }),
    ).rejects.toThrow(/técnico/)
    await expect(
      g.agenda.schedule({ ...base(), startsAt: clinicInstant(addDays(clinicDateKey(), -2), '09:00'), requestId: 'r5' }),
    ).rejects.toThrow(/pasado/)
  })
  it('controla versiones, transiciones, cancelación con motivo e historial', async () => {
    const g = createQaGateway()
    const id = await g.agenda.schedule({ ...base(), startsAt: clinicInstant(monday(), '10:00'), requestId: 'v1' })
    const v2 = await g.agenda.setStatus(id, 1, 'confirmada', null)
    expect(v2).toBe(2)
    await expect(g.agenda.setStatus(id, 1, 'cancelada', 'x')).rejects.toMatchObject({ kind: 'conflict' })
    await expect(g.agenda.setStatus(id, v2, 'finalizada', null)).rejects.toThrow(/no permitido/)
    await expect(g.agenda.setStatus(id, v2, 'cancelada', ' ')).rejects.toThrow(/motivo/)
    const v3 = await g.agenda.reschedule(id, v2, {
      startsAt: clinicInstant(monday(), '14:00'),
      staffId: 'qa-s1',
      branchId: 'qa-b1',
      durationMinutes: 30,
      reason: 'Pedido del paciente',
      force: false,
    })
    expect((await g.agenda.appointment(id)).status).toBe('programada')
    await g.agenda.setStatus(id, v3, 'cancelada', 'Motivo ficticio')
    const events = (await g.agenda.events(id)).map((e) => e.event)
    expect(events).toEqual(['creada', 'confirmada', 'reprogramada', 'cancelada'])
    const reminders = await g.agenda.reminders({ from: '2000-01-01T00:00:00Z', to: '2100-01-01T00:00:00Z' })
    expect(reminders.some((r) => r.appointmentId === id)).toBe(false)
    // El horario quedó libre.
    await g.agenda.schedule({
      ...base(),
      patientId: 'qa-pt3',
      startsAt: clinicInstant(monday(), '14:00'),
      requestId: 'v2',
    })
  })
  it('valida y busca pacientes', async () => {
    const g = createQaGateway()
    const id = await g.patients.save(null, {
      fullName: '  Paciente   Nueva ',
      phone: '8888-9999',
      phoneAlt: null,
      email: null,
      nationalId: 'abc-123',
      birthDate: null,
      address: null,
      notes: null,
      whatsappConsent: true,
      isActive: true,
    })
    const p = await g.patients.get(id)
    expect(p).toMatchObject({ fullName: 'Paciente Nueva', nationalId: 'ABC-123', code: 'P-000007' })
    await expect(
      g.patients.save(null, { ...p, nationalId: 'ABC-123', fullName: 'Otra persona' }),
    ).rejects.toMatchObject({ kind: 'duplicate' })
    await expect(g.patients.save(id, { ...p, birthDate: addDays(clinicDateKey(), 1) })).rejects.toThrow(/futura/)
  })
})
