/**
 * Configuración de ejecución. Solo valores públicos del cliente (Vite).
 * El modo QA (`vite --mode qa`) usa datos ficticios en memoria y nunca se conecta a Supabase.
 */

/** Referencia del proyecto Supabase exclusivo de Podo Life (docs/CONEXION_SUPABASE.md). */
export const EXPECTED_SUPABASE_PROJECT_REF = 'ahovrulqrbrsrwsflqfs'

export const IS_QA_MODE = import.meta.env.MODE === 'qa'

export interface SupabaseClientConfig {
  url: string
  publishableKey: string
}

export type ConfigResult = { ok: true; config: SupabaseClientConfig } | { ok: false; issues: string[] }

export function resolveSupabaseConfig(env: {
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_PUBLISHABLE_KEY?: string
}): ConfigResult {
  const issues: string[] = []
  const url = env.VITE_SUPABASE_URL?.trim() ?? ''
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''

  if (!url) {
    issues.push('Falta VITE_SUPABASE_URL.')
  } else {
    let host = ''
    try {
      const parsed = new URL(url)
      host = parsed.host
      if (parsed.protocol !== 'https:') issues.push('VITE_SUPABASE_URL debe usar HTTPS.')
    } catch {
      issues.push('VITE_SUPABASE_URL no es una URL válida.')
    }
    if (host && host !== `${EXPECTED_SUPABASE_PROJECT_REF}.supabase.co`) {
      issues.push(`VITE_SUPABASE_URL no corresponde al proyecto de Podo Life (${EXPECTED_SUPABASE_PROJECT_REF}).`)
    }
  }

  if (!key) {
    issues.push('Falta VITE_SUPABASE_PUBLISHABLE_KEY (clave publishable del proyecto).')
  } else if (/^sb_secret_/i.test(key) || /service_role/i.test(decodeJwtRole(key) ?? '')) {
    issues.push('La clave configurada es administrativa. En el frontend solo se admite la clave publishable.')
  }

  return issues.length ? { ok: false, issues } : { ok: true, config: { url, publishableKey: key } }
}

function decodeJwtRole(token: string): string | null {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return null
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    const payload = JSON.parse(json) as { role?: unknown }
    return typeof payload.role === 'string' ? payload.role : null
  } catch {
    return null
  }
}
