import { LogOut, RefreshCw, ServerCog, ShieldAlert } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { AuthLayout } from './AuthLayout'

export function FullScreenLoader({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas">
      <div className="flex flex-col items-center gap-4">
        <BrandLogo />
        <Spinner className="size-6 text-teal-600" label={label} />
      </div>
    </div>
  )
}

export function NoAccessScreen() {
  const { user, signOut } = useAuth()
  return (
    <AuthLayout>
      <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-amber-50 text-amber-800">
        <ShieldAlert className="size-6" />
      </span>
      <h1 className="mt-4 font-display text-2xl font-bold text-ink-900">Acceso no autorizado</h1>
      <p className="mt-2 text-sm text-ink-600">
        La cuenta <strong className="break-all">{user?.email}</strong> inició sesión, pero no está registrada como
        administrador de Podo Life Gestión. Solicite la autorización al propietario.
      </p>
      <Button variant="secondary" icon={<LogOut className="size-4" />} className="mt-6" onClick={() => void signOut()}>
        Cerrar sesión
      </Button>
    </AuthLayout>
  )
}

export function AuthErrorScreen() {
  const { error, retry, signOut } = useAuth()
  return (
    <AuthLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">No se pudo verificar el acceso</h1>
      <p className="mt-2 text-sm text-ink-600">{error ?? 'Error de conexión.'}</p>
      <div className="mt-6 flex gap-2">
        <Button icon={<RefreshCw className="size-4" />} onClick={retry}>
          Reintentar
        </Button>
        <Button variant="secondary" onClick={() => void signOut().catch(() => retry())}>
          Cerrar sesión
        </Button>
      </div>
    </AuthLayout>
  )
}

/** La aplicación no tiene configuración válida de Supabase (no se muestran datos de ejemplo). */
export function ConfigMissingScreen({ issues }: { issues: string[] }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas px-4">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-8 shadow-card">
        <BrandLogo />
        <span aria-hidden className="mt-6 grid size-12 place-items-center rounded-2xl bg-amber-50 text-amber-800">
          <ServerCog className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold text-ink-900">Configuración pendiente</h1>
        <p className="mt-2 text-sm text-ink-600">
          La aplicación no puede conectarse a la base de datos de Podo Life. Revise las variables públicas del cliente
          (archivo <code>.env</code>, ver <code>.env.example</code>):
        </p>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-ink-800">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}
