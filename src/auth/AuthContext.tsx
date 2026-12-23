import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { clearActivity, markActivity } from './activity'
import type { Access, Permission } from '@/types/access'
import type { SessionUser } from '@/types/domain'

export type AuthStatus = 'loading' | 'signed-out' | 'authorized' | 'unauthorized' | 'error'

interface AuthState {
  status: AuthStatus
  user: SessionUser | null
  /** Perfil y permisos efectivos (los aplica el backend; aquí solo se adapta la interfaz). */
  access: Access | null
  can(permission: Permission): boolean
  error: string | null
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  retry(): void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const gateway = useGateway()
  const queryClient = useQueryClient()
  const [user, setUser] = useState<SessionUser | null>(null)
  const [access, setAccess] = useState<Access | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const resolve = useCallback(
    async (next: SessionUser | null) => {
      setUser(next)
      if (!next) {
        setAccess(null)
        setStatus('signed-out')
        return
      }
      try {
        const granted = await gateway.auth.access()
        setAccess(granted)
        setStatus(granted ? 'authorized' : 'unauthorized')
        setError(null)
      } catch (e) {
        setError(toAppError(e).message)
        setStatus('error')
      }
    },
    [gateway],
  )

  useEffect(() => {
    let active = true
    gateway.auth
      .getSession()
      .then((session) => {
        if (active) void resolve(session)
      })
      .catch((e) => {
        if (!active) return
        setError(toAppError(e).message)
        setStatus('error')
      })
    const unsubscribe = gateway.auth.onChange((next) => {
      if (!active) return
      // Evita llamadas a Supabase dentro del callback de onAuthStateChange.
      setTimeout(() => {
        if (active) void resolve(next)
      }, 0)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [gateway, resolve, attempt])

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      access,
      can: (permission) => access?.permissions.includes(permission) ?? false,
      error,
      async signIn(email, password) {
        const next = await gateway.auth.signIn(email, password)
        markActivity()
        await resolve(next)
      },
      async signOut() {
        // Cierre solo en este equipo; aunque falle la red, la interfaz queda bloqueada y sin datos en memoria.
        try {
          await gateway.auth.signOut()
        } catch {
          /* la sesión local ya se retiró en el gateway */
        } finally {
          queryClient.clear()
          clearActivity()
          await resolve(null)
        }
      },
      retry() {
        setStatus('loading')
        setAttempt((n) => n + 1)
      },
    }),
    [status, user, access, error, gateway, resolve, queryClient],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}

export function useAuth(): AuthState {
  const ctx = use(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
