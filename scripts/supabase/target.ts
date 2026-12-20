/**
 * Destino de los procesos privados de configuración (carga inicial, alta del administrador).
 * Solo admite la pila local o el proyecto oficial de Podo Life; nunca otro proyecto.
 * Las claves se leen del entorno y no se imprimen.
 */

export const EXPECTED_PROJECT_REF = 'ahovrulqrbrsrwsflqfs'

export type Destino = 'nube' | 'local'

export interface Target {
  url: string
  headers: Record<string, string>
}

export function parseDestino(value: string | undefined): Destino {
  if (value === 'nube' || value === 'local') return value
  throw new Error('Indique --destino local o --destino nube.')
}

/** Valida SUPABASE_URL contra el destino y arma los encabezados con la clave de servicio. */
export function resolveTarget(destino: Destino, env: NodeJS.ProcessEnv = process.env): Target {
  const url = (env.SUPABASE_URL ?? '').replace(/\/+$/, '')
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (!url || !key) throw new Error('Defina SUPABASE_URL y SUPABASE_SECRET_KEY (o SUPABASE_SERVICE_ROLE_KEY).')
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    throw new Error('SUPABASE_URL no es una URL válida.')
  }
  if (destino === 'local' && !['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error('--destino local solo admite la pila local de Supabase (127.0.0.1).')
  }
  if (destino === 'nube' && host !== `${EXPECTED_PROJECT_REF}.supabase.co`) {
    throw new Error(`SUPABASE_URL no corresponde al proyecto de Podo Life (${EXPECTED_PROJECT_REF}).`)
  }
  if (/^sb_publishable_/i.test(key)) throw new Error('Se requiere la clave secreta de servicio, no la publicable.')
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' }
  // Las claves «sb_secret_» van solo en apikey; las JWT heredadas también como Bearer.
  if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`
  return { url, headers }
}

/** Llama a la API con el destino validado; los errores no incluyen la clave. */
export async function request<T>(target: Target, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${target.url}${path}`, {
    ...init,
    headers: { ...target.headers, ...(init.headers as Record<string, string> | undefined) },
  })
  const text = await response.text()
  if (!response.ok) throw new HttpError(response.status, text.slice(0, 500))
  return (text ? JSON.parse(text) : null) as T
}

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, body: string) {
    super(`Solicitud rechazada (${status}): ${body}`)
    this.status = status
  }
}
