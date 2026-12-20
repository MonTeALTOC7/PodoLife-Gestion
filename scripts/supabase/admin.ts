/**
 * Alta del usuario administrador — proceso de configuración PRIVADO e idempotente.
 *
 *   PODOLIFE_ADMIN_EMAIL=… PODOLIFE_ADMIN_PASSWORD=… SUPABASE_URL=… SUPABASE_SECRET_KEY=… \
 *     node scripts/supabase/admin.ts --destino local|nube [--restablecer-clave]
 *
 * - Crea el usuario con el correo confirmado (el registro público está desactivado) o reutiliza el existente.
 * - Lo registra en public.app_admins sin duplicar ni modificar un registro previo.
 * - No cambia la contraseña de un usuario existente salvo con --restablecer-clave.
 * - Nunca imprime la contraseña ni la clave de servicio.
 */
import { parseArgs } from 'node:util'
import { HttpError, parseDestino, request, resolveTarget, type Destino, type Target } from './target.ts'

interface AuthUser {
  id: string
  email?: string
}

export interface AdminResult {
  userId: string
  userCreated: boolean
  adminRegistered: boolean
  passwordReset: boolean
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateCredentials(email: string | undefined, password: string | undefined) {
  if (!email || !EMAIL.test(email)) throw new Error('PODOLIFE_ADMIN_EMAIL no es un correo válido.')
  if (!password || password.length < 10 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
    throw new Error('PODOLIFE_ADMIN_PASSWORD debe tener al menos 10 caracteres, con letras y números.')
  }
  return { email: email.trim().toLowerCase(), password }
}

async function findUser(target: Target, email: string): Promise<AuthUser | null> {
  for (let page = 1; page <= 50; page++) {
    const res = await request<{ users: AuthUser[] }>(target, `/auth/v1/admin/users?page=${page}&per_page=200`)
    const found = res.users.find((u) => u.email?.toLowerCase() === email)
    if (found) return found
    if (res.users.length < 200) return null
  }
  return null
}

export async function ensureAdmin(
  destino: Destino,
  credentials: { email: string; password: string; displayName?: string | null },
  options: { resetPassword?: boolean; env?: NodeJS.ProcessEnv } = {},
): Promise<AdminResult> {
  const target = resolveTarget(destino, options.env)
  const { email, password } = validateCredentials(credentials.email, credentials.password)

  let user = await findUser(target, email)
  let userCreated = false
  let passwordReset = false
  if (!user) {
    try {
      user = await request<AuthUser>(target, '/auth/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({ email, password, email_confirm: true }),
      })
      userCreated = true
    } catch (error) {
      // Creación concurrente: volver a buscar.
      if (!(error instanceof HttpError) || error.status !== 422) throw error
      user = await findUser(target, email)
      if (!user) throw error
    }
  } else if (options.resetPassword) {
    await request(target, `/auth/v1/admin/users/${user.id}`, {
      method: 'PUT',
      body: JSON.stringify({ password }),
    })
    passwordReset = true
  }

  const inserted = await request<unknown[]>(target, '/rest/v1/app_admins?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify([{ user_id: user.id, display_name: credentials.displayName?.trim() || null }]),
  })
  return { userId: user.id, userCreated, adminRegistered: inserted.length > 0, passwordReset }
}

async function main() {
  const { values } = parseArgs({
    options: {
      destino: { type: 'string' },
      'restablecer-clave': { type: 'boolean', default: false },
    },
  })
  const destino = parseDestino(values.destino)
  const result = await ensureAdmin(
    destino,
    {
      email: process.env.PODOLIFE_ADMIN_EMAIL ?? '',
      password: process.env.PODOLIFE_ADMIN_PASSWORD ?? '',
      displayName: process.env.PODOLIFE_ADMIN_NAME ?? null,
    },
    { resetPassword: values['restablecer-clave'] },
  )
  console.log(
    [
      `Usuario administrador ${result.userCreated ? 'creado' : 'existente'}.`,
      result.passwordReset ? 'Contraseña restablecida.' : null,
      result.adminRegistered ? 'Registrado en app_admins.' : 'Ya estaba registrado en app_admins (sin cambios).',
    ]
      .filter(Boolean)
      .join(' '),
  )
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
