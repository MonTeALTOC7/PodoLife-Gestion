// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import vigiaRespaldo, { config } from '../functions/vigia-respaldo'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('reloj del vigía de respaldos (Netlify)', () => {
  it('se programa cada 3 horas', () => {
    expect(config.schedule).toBe('13 */3 * * *')
  })

  it('sin token no llama a GitHub', async () => {
    vi.stubEnv('RESPALDO_GITHUB_TOKEN', '')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const r = await vigiaRespaldo()
    expect(await r.text()).toBe('sin token')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('con token pide ejecutar el vigía en main', async () => {
    vi.stubEnv('RESPALDO_GITHUB_TOKEN', 'token-de-prueba')
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const r = await vigiaRespaldo()
    expect(r.status).toBe(200)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe(
      'https://api.github.com/repos/MonTeALTOC7/PodoLife-Gestion/actions/workflows/vigia-respaldo.yml/dispatches',
    )
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer token-de-prueba')
    expect(JSON.parse(init.body)).toEqual({ ref: 'main' })
  })

  it('informa un rechazo de GitHub sin exponer el token', async () => {
    vi.stubEnv('RESPALDO_GITHUB_TOKEN', 'token-de-prueba')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 401 })))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const r = await vigiaRespaldo()
    expect(r.status).toBe(502)
    expect(error.mock.calls.join(' ')).not.toContain('token-de-prueba')
  })
})
