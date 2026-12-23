/**
 * Alta y desactivación de usuarios. La ejecuta una función Edge de Supabase: la clave de servicio
 * solo existe aquí, en el servidor. Cada solicitud se autoriza con la sesión de quien la hace
 * (permiso «users.manage», que solo tiene el administrador) y el perfil se asigna con esa misma
 * sesión, de modo que la base de datos vuelve a comprobarlo. Sin dependencias: API HTTP de Supabase.
 */
export interface FunctionEnv {
  url: string
  publishableKey: string
  serviceKey: string
}

export interface CreateUserRequest {
  action: 'create'
  email: string
  password: string
  role: 'administrador' | 'recepcion' | 'tecnico'
  displayName: string
  staffId?: string | null
}

export interface SetActiveRequest {
  action: 'set-active'
  userId: string
  active: boolean
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Bloqueo de inicio de sesión sin fecha práctica de vencimiento (100 años). */
const BAN = '876000h'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const fail = (status: number, message: string, hint?: string) => reply(status, { error: message, hint })

async function asJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 10 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
    return 'La contraseña temporal debe tener al menos 10 caracteres, con letras y números.'
  }
  return password.length > 72 ? 'La contraseña no puede superar 72 caracteres.' : null
}

export async function handle(req: Request, env: FunctionEnv, fetcher: typeof fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return fail(405, 'Método no permitido.')
  const authorization = req.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return fail(401, 'Ingrese nuevamente.')

  /** RPC con la sesión de quien llama: la base aplica sus permisos. */
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const res = await fetcher(`${env.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: env.publishableKey, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    })
    const text = await res.text()
    return { ok: res.ok, status: res.status, data: text ? (JSON.parse(text) as unknown) : null }
  }
  /** API de administración de Auth con la clave de servicio. */
  const auth = (path: string, method: string, body?: unknown) =>
    fetcher(`${env.url}/auth/v1/admin/users${path}`, {
      method,
      headers: {
        apikey: env.serviceKey,
        // Las claves nuevas (sb_secret_…) no son JWT: van solo en «apikey».
        ...(env.serviceKey.startsWith('sb_') ? {} : { Authorization: `Bearer ${env.serviceKey}` }),
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  const rpcFailure = (r: { status: number; data: unknown }) => {
    const e = (r.data ?? {}) as { message?: string; hint?: string; code?: string }
    const status = e.code === '42501' ? 403 : r.status === 401 ? 401 : 400
    const message = e.code === 'P0001' || e.code === 'P0002' || e.code === '42501' ? e.message : undefined
    return fail(status, message ?? 'No se pudo completar la operación.', e.hint)
  }

  try {
    const allowed = await rpc('has_permission', { p_permission: 'users.manage' })
    if (!allowed.ok) return fail(401, 'Ingrese nuevamente.')
    if (allowed.data !== true) return fail(403, 'Solo un administrador puede gestionar usuarios.')

    const input = (await req.json().catch(() => null)) as CreateUserRequest | SetActiveRequest | null

    if (input?.action === 'create') {
      const email = String(input.email ?? '')
        .trim()
        .toLowerCase()
      const displayName = String(input.displayName ?? '').trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Indique un correo válido.')
      if (!displayName || displayName.length > 120) return fail(400, 'Escriba el nombre del usuario.')
      if (!['administrador', 'recepcion', 'tecnico'].includes(input.role)) return fail(400, 'Perfil no válido.')
      if (input.role === 'tecnico' && !UUID.test(String(input.staffId ?? ''))) {
        return fail(400, 'Vincule el usuario técnico con su ficha de personal.', 'personal_requerido')
      }
      const problem = passwordProblem(input.password)
      if (problem) return fail(400, problem)

      const created = await auth('', 'POST', { email, password: input.password, email_confirm: true })
      const user = await asJson(created)
      if (!created.ok) {
        const exists = created.status === 422 || /already|registered|exists/i.test(JSON.stringify(user))
        return exists
          ? fail(
              409,
              'Ya existe una cuenta con ese correo. Use «Cuenta existente» para darle un perfil.',
              'cuenta_existente',
            )
          : fail(400, 'No se pudo crear la cuenta. Revise el correo y la contraseña.')
      }
      const userId = String(user.id)
      const assigned = await rpc('assign_app_user', {
        p_email: email,
        p_role: input.role,
        p_display_name: displayName,
        p_staff_id: input.role === 'tecnico' ? input.staffId : null,
      })
      if (!assigned.ok) {
        // No dejar una cuenta recién creada y sin perfil.
        await auth(`/${userId}`, 'DELETE')
        return rpcFailure(assigned)
      }
      return reply(200, { userId })
    }

    if (input?.action === 'set-active') {
      if (!UUID.test(String(input.userId ?? '')) || typeof input.active !== 'boolean') {
        return fail(400, 'Solicitud incompleta.')
      }
      // Primero la base: corta el acceso a los datos de inmediato, incluso en sesiones abiertas.
      const changed = await rpc('set_app_user_active', { p_user_id: input.userId, p_active: input.active })
      if (!changed.ok) return rpcFailure(changed)
      // Después Auth: impide (o permite) iniciar sesión.
      const banned = await auth(`/${input.userId}`, 'PUT', { ban_duration: input.active ? 'none' : BAN })
      return reply(200, { userId: input.userId, loginUpdated: banned.ok })
    }

    return fail(400, 'Solicitud no reconocida.')
  } catch {
    return fail(500, 'No se pudo completar la operación. Intente de nuevo.')
  }
}
