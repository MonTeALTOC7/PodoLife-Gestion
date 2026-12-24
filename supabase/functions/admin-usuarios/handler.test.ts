import { describe, expect, it, vi } from 'vitest'
import { handle, type FunctionEnv } from './handler'

const env: FunctionEnv = { url: 'http://local.test', publishableKey: 'sb_publishable_x', serviceKey: 'sb_secret_x' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const request = (body: unknown, authorization = 'Bearer sesion') =>
  new Request('http://local.test/functions/v1/admin-usuarios', {
    method: 'POST',
    headers: authorization ? { Authorization: authorization } : {},
    body: JSON.stringify(body),
  })
const create = {
  action: 'create',
  email: 'a@ejemplo.test',
  password: 'Temporal-12345',
  role: 'recepcion',
  displayName: 'A',
}

function server(routes: Record<string, () => Response>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method} ${String(input).replace(env.url, '')}`
    const route = routes[key]
    if (!route) throw new Error(`Llamada no prevista: ${key}`)
    return route()
  })
}
const allowed = { 'POST /rest/v1/rpc/has_permission': () => json(200, true) }

describe('función admin-usuarios', () => {
  it('sin sesión o sin permiso no toca la API de administración', async () => {
    const none = server({})
    expect((await handle(request(create, ''), env, none)).status).toBe(401)
    expect(none).not.toHaveBeenCalled()
    const denied = server({ 'POST /rest/v1/rpc/has_permission': () => json(200, false) })
    expect((await handle(request(create), env, denied)).status).toBe(403)
    expect(denied).toHaveBeenCalledTimes(1)
  })

  it('crea la cuenta y asigna el perfil con la sesión de quien llama', async () => {
    const fetcher = server({
      ...allowed,
      'POST /auth/v1/admin/users': () => json(200, { id: 'u-1' }),
      'POST /rest/v1/rpc/assign_app_user': () => json(200, 'u-1'),
    })
    const res = await handle(request(create), env, fetcher)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ userId: 'u-1' })
    const [, admin, assign] = fetcher.mock.calls.map((c) => c[1]?.headers as Record<string, string>)
    expect(admin!.apikey).toBe(env.serviceKey)
    expect(assign).toMatchObject({ apikey: env.publishableKey, Authorization: 'Bearer sesion' })
  })

  it('si el perfil falla, borra la cuenta recién creada', async () => {
    const fetcher = server({
      ...allowed,
      'POST /auth/v1/admin/users': () => json(200, { id: 'u-2' }),
      'POST /rest/v1/rpc/assign_app_user': () => json(400, { code: 'P0001', message: 'Perfil no válido.' }),
      'DELETE /auth/v1/admin/users/u-2': () => json(200, {}),
    })
    const res = await handle(request(create), env, fetcher)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'Perfil no válido.' })
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('rechaza datos incompletos antes de crear nada y no modifica una cuenta existente', async () => {
    for (const body of [
      { ...create, email: 'mal' },
      { ...create, password: 'corta1' },
      { ...create, role: 'root' },
      { ...create, role: 'tecnico' },
    ]) {
      const fetcher = server(allowed)
      expect((await handle(request(body), env, fetcher)).status).toBe(400)
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
    const exists = server({
      ...allowed,
      'POST /auth/v1/admin/users': () => json(422, { error_code: 'email_exists' }),
    })
    expect((await handle(request(create), env, exists)).status).toBe(409)
    expect(exists).toHaveBeenCalledTimes(2)
  })

  it('desactiva primero en la base y después bloquea el inicio de sesión', async () => {
    const id = '00000000-0000-4000-8000-0000000000c3'
    const fetcher = server({
      ...allowed,
      'POST /rest/v1/rpc/set_app_user_active': () => new Response(null, { status: 204 }),
      [`PUT /auth/v1/admin/users/${id}`]: () => json(200, {}),
    })
    const res = await handle(request({ action: 'set-active', userId: id, active: false }), env, fetcher)
    expect(await res.json()).toEqual({ userId: id, loginUpdated: true })
    expect(JSON.parse(String(fetcher.mock.calls[2]![1]?.body))).toEqual({ ban_duration: '876000h' })
  })
})
