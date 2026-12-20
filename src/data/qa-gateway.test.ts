import { beforeEach, describe, expect, it } from 'vitest'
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
      validFrom: '2026-12-20',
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
})
