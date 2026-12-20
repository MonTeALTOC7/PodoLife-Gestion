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
})
