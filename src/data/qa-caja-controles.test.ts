import { beforeEach, describe, expect, it } from 'vitest'
import { QA_CREDENTIALS, QA_RECEPCION_EMAIL, QA_TECNICO_EMAIL, createQaGateway } from './qa-gateway'

beforeEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/?qa=demo')
})

const as = (g: ReturnType<typeof createQaGateway>, email: string) => g.auth.signIn(email, QA_CREDENTIALS.password)
const count = (sessionId: string, countedCash: number, justification?: string) => ({
  requestId: crypto.randomUUID(),
  sessionId,
  countedCash,
  justification: justification ?? null,
})

/** Caso real: fondo C$ 1,000.00 + ingresos C$ 2,110.00 = esperado C$ 3,110.00; se cuentan C$ 3,000.00. */
async function openWithRealCase() {
  const g = createQaGateway()
  await as(g, QA_RECEPCION_EMAIL)
  const id = await g.operations.openCash({ branchId: 'qa-b1', openingCash: 1000 })
  await g.operations.cashMovement({
    requestId: crypto.randomUUID(),
    sessionId: id,
    kind: 'ingreso',
    amount: 2110,
    reason: 'Cobros del día',
  })
  return { g, id }
}

describe('arqueo de caja en modo QA (réplica de las reglas SQL)', () => {
  it('con faltante: no cierra directo, exige reconteo y justificación, y la autoriza solo un administrador', async () => {
    const { g, id } = await openWithRealCase()
    expect((await g.operations.cashSummary(id)).expectedCash).toBe('3110.00')

    // Cerrar sin contar, o con diferencia, se rechaza.
    await expect(g.operations.closeCash({ sessionId: id })).rejects.toThrow(/Cuente el efectivo/)
    const first = await g.operations.submitCashCount(count(id, 3000))
    expect(first).toMatchObject({ attemptNo: 1, difference: '-110.00', status: 'reconteo_requerido' })
    await expect(g.operations.closeCash({ sessionId: id })).rejects.toThrow(/diferencia/i)

    // El reconteo con diferencia exige justificación.
    await expect(g.operations.submitCashCount(count(id, 3000))).rejects.toThrow(/justificación/i)
    const second = await g.operations.submitCashCount(count(id, 3000, 'Se entregó vuelto de más al paciente'))
    expect(second).toMatchObject({ attemptNo: 2, difference: '-110.00', status: 'pendiente_autorizacion' })
    await expect(g.operations.closeCash({ sessionId: id })).rejects.toThrow(/diferencia/i)

    // Recepción no autoriza ni ve alertas.
    await expect(
      g.operations.authorizeCashException({ sessionId: id, note: 'Autorizado por mí mismo' }),
    ).rejects.toMatchObject({
      kind: 'forbidden',
    })
    await expect(g.operations.cashAlerts()).rejects.toMatchObject({ kind: 'forbidden' })

    // El administrador ve la alerta, autoriza y la diferencia real queda registrada.
    await as(g, QA_CREDENTIALS.email)
    expect((await g.operations.cashAlerts()).map((a) => [a.amount, a.kind])).toEqual([['-110.00', 'faltante']])
    await expect(g.operations.authorizeCashException({ sessionId: id, note: 'corto' })).rejects.toThrow(/mínimo 10/)
    await g.operations.authorizeCashException({ sessionId: id, note: 'Revisado con la recepcionista y el video' })
    const closed = (await g.operations.cashSessions()).find((s) => s.id === id)!
    expect(closed).toMatchObject({
      status: 'cerrada',
      closeKind: 'excepcional',
      difference: '-110.00',
      countedCash: '3000.00',
    })
    const detail = await g.operations.cashDetail(id)
    expect(detail.authorizedBy).toBe('Administrador')
    expect(detail.closedBy).toBe('Recepción QA')
    expect(detail.attempts).toHaveLength(2)
    expect(detail.audit?.map((e) => e.event)).toEqual(['apertura', 'conteo', 'alerta', 'conteo', 'cierre_excepcional'])
    expect(await g.operations.cashAlerts()).toEqual([])
    // Un arqueo cerrado no admite más conteos.
    await expect(g.operations.submitCashCount(count(id, 3110))).rejects.toThrow(/cerrada/)
  })

  it('cuadrada: cierre normal y sin alerta', async () => {
    const { g, id } = await openWithRealCase()
    expect(await g.operations.submitCashCount(count(id, 3110))).toMatchObject({ difference: '0.00', status: 'cuadra' })
    await g.operations.closeCash({ sessionId: id })
    expect((await g.operations.cashSessions()).find((s) => s.id === id)).toMatchObject({
      closeKind: 'normal',
      difference: '0.00',
    })
  })

  it('sobrante sigue el mismo camino; un reconteo que cuadra resuelve la alerta', async () => {
    const { g, id } = await openWithRealCase()
    expect(await g.operations.submitCashCount(count(id, 3200))).toMatchObject({ difference: '90.00' })
    expect(await g.operations.submitCashCount(count(id, 3110))).toMatchObject({ status: 'cuadra' })
    await as(g, QA_CREDENTIALS.email)
    expect(await g.operations.cashAlerts()).toEqual([])
    await g.operations.closeCash({ sessionId: id })
  })

  it('un movimiento posterior al conteo invalida el cierre', async () => {
    const { g, id } = await openWithRealCase()
    await g.operations.submitCashCount(count(id, 3110))
    await g.operations.cashMovement({
      requestId: crypto.randomUUID(),
      sessionId: id,
      kind: 'ingreso',
      amount: 10,
      reason: 'Cambio',
    })
    await expect(g.operations.closeCash({ sessionId: id })).rejects.toThrow(/después del último conteo/)
  })

  it('el conteo por denominaciones debe sumar lo contado', async () => {
    const { g, id } = await openWithRealCase()
    await expect(
      g.operations.submitCashCount({ ...count(id, 3000), denominations: [{ value: 1000, qty: 2 }] }),
    ).rejects.toThrow(/denominaciones/)
    expect(
      await g.operations.submitCashCount({
        ...count(id, 3110),
        denominations: [
          { value: 1000, qty: 3 },
          { value: 100, qty: 1 },
          { value: 10, qty: 1 },
        ],
      }),
    ).toMatchObject({ status: 'cuadra' })
  })

  it('el conteo es idempotente por requestId', async () => {
    const { g, id } = await openWithRealCase()
    const input = count(id, 3000)
    await g.operations.submitCashCount(input)
    await g.operations.submitCashCount(input)
    expect((await g.operations.cashDetail(id)).attempts).toHaveLength(1)
  })

  it('el técnico no abre, consulta ni cuenta la caja', async () => {
    const g = createQaGateway()
    await as(g, QA_TECNICO_EMAIL)
    await expect(g.operations.openCash({ branchId: 'qa-b1', openingCash: 0 })).rejects.toMatchObject({
      kind: 'forbidden',
    })
    await expect(g.operations.cashSessions()).rejects.toMatchObject({ kind: 'forbidden' })
  })
})

describe('perfiles en modo QA', () => {
  it('cada perfil recibe sus permisos y nadie sin perfil entra', async () => {
    const g = createQaGateway()
    await as(g, QA_CREDENTIALS.email)
    expect((await g.auth.access())?.role).toBe('administrador')
    await as(g, QA_RECEPCION_EMAIL)
    const rec = await g.auth.access()
    expect(rec?.role).toBe('recepcion')
    expect(rec?.permissions).not.toContain('payroll.read')
    await as(g, QA_TECNICO_EMAIL)
    expect((await g.auth.access())?.permissions).toContain('clinical.write')
    await g.auth.signIn('sinacceso@qa.podolife.test', QA_CREDENTIALS.password)
    expect(await g.auth.access()).toBeNull()
  })

  it('solo el administrador gestiona usuarios y la cuenta original está protegida', async () => {
    const g = createQaGateway()
    await as(g, QA_RECEPCION_EMAIL)
    await expect(g.users.list()).rejects.toMatchObject({ kind: 'forbidden' })
    await as(g, QA_CREDENTIALS.email)
    const rows = await g.users.list()
    expect(rows[0]).toMatchObject({ role: 'administrador', protected: true })
    await expect(g.users.setActive('qa-admin', false)).rejects.toThrow(/administradora/)
    await expect(g.users.assign({ email: 'inexistente@x.test', role: 'recepcion', displayName: 'X' })).rejects.toThrow(
      /No existe una cuenta/,
    )
    const tech = { email: 'nuevo@qa.podolife.test', role: 'tecnico' as const, displayName: 'Nuevo técnico' }
    await expect(g.users.assign(tech)).rejects.toThrow(/ficha de personal/)
    await expect(g.users.assign({ ...tech, staffId: 'qa-s3' })).rejects.toThrow(/ficha de personal/)
    await g.users.assign({ ...tech, staffId: 'qa-s2' })
    await g.users.setActive('qa-nuevo', false)
    expect((await g.users.list()).find((u) => u.userId === 'qa-nuevo')?.isActive).toBe(false)
  })

  it('las notas clínicas exigen permiso y solo se agregan', async () => {
    const g = createQaGateway()
    await as(g, QA_RECEPCION_EMAIL)
    await expect(g.patients.notes('qa-pt1')).rejects.toMatchObject({ kind: 'forbidden' })
    await as(g, QA_TECNICO_EMAIL)
    const patientId = (await g.patients.list())[0]!.id
    const first = await g.patients.addNote({
      patientId,
      kind: 'observacion',
      body: 'Onicocriptosis leve en el pie izquierdo',
    })
    await g.patients.addNote({
      patientId,
      kind: 'observacion',
      body: 'Corrección: es el pie derecho',
      correctsId: first,
    })
    const notes = await g.patients.notes(patientId)
    expect(notes).toHaveLength(2)
    expect(notes.every((n) => n.authorName === 'Técnico QA')).toBe(true)
    expect(notes.find((n) => n.id === first)?.body).toBe('Onicocriptosis leve en el pie izquierdo')
  })

  it('el técnico solo ve su ficha, sus citas y sus pacientes, y no anota en citas de otro paciente', async () => {
    const g = createQaGateway()
    await as(g, QA_CREDENTIALS.email)
    const range = { from: '2000-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z' }
    const everything = await g.agenda.appointments(range)
    const foreign = everything.find((a) => a.staffId !== 'qa-s1')!
    await as(g, QA_TECNICO_EMAIL)
    const own = await g.agenda.appointments(range)
    expect(own.length).toBeGreaterThan(0)
    expect(own.every((a) => a.staffId === 'qa-s1')).toBe(true)
    expect((await g.catalog.staff()).map((m) => m.id)).toEqual(['qa-s1'])
    const assigned = new Set(own.filter((a) => a.status !== 'cancelada').map((a) => a.patientId))
    expect((await g.patients.list()).map((p) => p.id).sort()).toEqual([...assigned].sort())
    await expect(g.agenda.appointment(foreign.id)).rejects.toMatchObject({ kind: 'not_found' })
    const mine = own.find((a) => a.status !== 'cancelada')!
    const other = own.find((a) => a.patientId !== mine.patientId && a.status !== 'cancelada')
    const note = { patientId: mine.patientId, kind: 'observacion' as const, body: 'Nota vinculada a una cita' }
    await expect(g.patients.addNote({ ...note, appointmentId: foreign.id })).rejects.toThrow(/no corresponde/)
    if (other) await expect(g.patients.addNote({ ...note, appointmentId: other.id })).rejects.toThrow(/no corresponde/)
    await g.patients.addNote({ ...note, appointmentId: mine.id })
    // Sin «agenda.write» ni «patients.write»: no agenda, no reprograma y no edita pacientes.
    await expect(g.agenda.updateDetails(mine.id, mine.version, mine.channel, null)).rejects.toMatchObject({
      kind: 'forbidden',
    })
  })

  it('el administrador crea usuarios que pueden ingresar y los desactiva', async () => {
    const g = createQaGateway()
    await as(g, QA_CREDENTIALS.email)
    const input = { email: 'alta@qa.podolife.test', role: 'recepcion' as const, displayName: 'Alta' }
    await expect(g.users.create({ ...input, password: 'corta1' })).rejects.toThrow(/10 caracteres/)
    await g.users.create({ ...input, password: 'Temporal-12345' })
    await expect(g.users.create({ ...input, password: 'Temporal-12345' })).rejects.toMatchObject({ kind: 'duplicate' })
    await g.auth.signIn(input.email, 'Temporal-12345')
    expect((await g.auth.access())?.role).toBe('recepcion')
    await expect(g.users.create({ ...input, email: 'x@x.test', password: 'Temporal-12345' })).rejects.toMatchObject({
      kind: 'forbidden',
    })
    await as(g, QA_CREDENTIALS.email)
    const id = (await g.users.list()).find((u) => u.email === input.email)!.userId
    await g.users.setActive(id, false)
    await expect(g.auth.signIn(input.email, 'Temporal-12345')).rejects.toMatchObject({ kind: 'auth' })
  })
})

describe('separación entre arqueo y autorización en modo QA', () => {
  it('quien contó no autoriza si hay otro administrador; si es el único, sigue el procedimiento excepcional', async () => {
    const g = createQaGateway()
    await as(g, QA_CREDENTIALS.email)
    const open = async () => {
      const id = await g.operations.openCash({ branchId: 'qa-b1', openingCash: 100 })
      await g.operations.submitCashCount(count(id, 90))
      await g.operations.submitCashCount(count(id, 90, 'Faltante sin comprobante'))
      return id
    }
    const first = await open()
    expect((await g.operations.cashDetail(first)).authorizationMode).toBe('unico_administrador')
    const note = 'No hay otro administrador; verifiqué el faltante con el personal'
    await expect(g.operations.authorizeCashException({ sessionId: first, note })).rejects.toThrow(/No hay otro/)
    await g.operations.authorizeCashException({ sessionId: first, note, singleAdmin: true })
    expect(await g.operations.cashDetail(first)).toMatchObject({ selfAuthorized: true, authorizationMode: null })

    await g.users.assign({ email: 'nuevo@qa.podolife.test', role: 'administrador', displayName: 'Segunda' })
    const second = await open()
    expect((await g.operations.cashDetail(second)).authorizationMode).toBe('requiere_otro')
    await expect(g.operations.authorizeCashException({ sessionId: second, note, singleAdmin: true })).rejects.toThrow(
      /hay otra persona que puede autorizar/,
    )
    await as(g, 'nuevo@qa.podolife.test')
    await g.operations.authorizeCashException({ sessionId: second, note: 'Revisado por una segunda persona' })
    expect((await g.operations.cashDetail(second)).selfAuthorized).toBe(false)

    // Si los dos administradores contaron, ninguno autoriza: hace falta uno que no haya contado.
    await as(g, QA_CREDENTIALS.email)
    const both = await g.operations.openCash({ branchId: 'qa-b1', openingCash: 100 })
    await g.operations.submitCashCount(count(both, 90))
    await as(g, 'nuevo@qa.podolife.test')
    await g.operations.submitCashCount(count(both, 90, 'Faltante confirmado por la segunda persona'))
    for (const email of [QA_CREDENTIALS.email, 'nuevo@qa.podolife.test']) {
      await as(g, email)
      await expect(g.operations.authorizeCashException({ sessionId: both, note, singleAdmin: true })).rejects.toThrow(
        /hay otra persona que puede autorizar/,
      )
    }
  })
})
