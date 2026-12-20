import { describe, expect, it } from 'vitest'
import { resolveSupabaseConfig } from './env'

const URL_OK = 'https://ahovrulqrbrsrwsflqfs.supabase.co'

describe('resolveSupabaseConfig', () => {
  it('acepta la URL del proyecto Podo Life y una clave publishable', () => {
    const result = resolveSupabaseConfig({
      VITE_SUPABASE_URL: URL_OK,
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
    })
    expect(result.ok).toBe(true)
  })
  it('informa variables faltantes', () => {
    const result = resolveSupabaseConfig({})
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues).toHaveLength(2)
  })
  it('rechaza otro proyecto de Supabase', () => {
    const result = resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'https://otroproyecto.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues.join()).toMatch(/no corresponde/)
  })
  it('rechaza claves administrativas en el frontend', () => {
    const secret = resolveSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' })
    expect(secret.ok).toBe(false)
    const payload = btoa(JSON.stringify({ role: 'service_role' })).replace(/=+$/, '')
    const legacy = resolveSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: `x.${payload}.y` })
    expect(legacy.ok).toBe(false)
  })
  it('exige HTTPS', () => {
    const result = resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'http://ahovrulqrbrsrwsflqfs.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
    })
    expect(result.ok).toBe(false)
  })
})
