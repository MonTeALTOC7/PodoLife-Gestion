import { KeyRound, LogOut, MonitorX, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthContext'
import { IDLE_MINUTES } from '@/auth/useIdleSignOut'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { InputField } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { PASSWORD_HINT, passwordProblem } from '../auth/password'

export function AccountSection() {
  return (
    <div className="flex flex-col gap-4">
      <AccountCard />
      <PasswordCard />
      <SessionsCard />
    </div>
  )
}

function AccountCard() {
  const { user, signOut } = useAuth()
  const gateway = useGateway()
  return (
    <Card>
      <CardHeader
        icon={<ShieldCheck className="size-4" />}
        title="Administrador"
        description="Acceso operativo único de la clínica."
      />
      <dl className="grid gap-4 px-5 py-5 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-ink-500">Correo</dt>
          <dd className="mt-0.5 text-sm font-medium break-all text-ink-900">{user?.email}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">Permisos</dt>
          <dd className="mt-1">
            <Badge tone="teal">Administrador autorizado</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">Fuente de datos</dt>
          <dd className="mt-0.5 text-sm text-ink-900">
            {gateway.kind === 'qa' ? 'QA (ficticia, en memoria)' : 'Supabase (proyecto Podo Life)'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">Seguridad</dt>
          <dd className="mt-0.5 text-sm text-ink-700">
            Acceso validado por RLS en la base de datos. Sin acceso anónimo.
          </dd>
        </div>
      </dl>
      <div className="border-t border-line px-5 py-3">
        <Button variant="secondary" icon={<LogOut className="size-4" />} onClick={() => void signOut()}>
          Cerrar sesión
        </Button>
      </div>
    </Card>
  )
}

function PasswordCard() {
  const gateway = useGateway()
  const toast = useToast()
  const [v, setV] = useState({ password: '', confirm: '' })
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const next: typeof errors = {}
    const problem = passwordProblem(v.password)
    if (problem) next.password = problem
    if (v.confirm !== v.password) next.confirm = 'Las contraseñas no coinciden.'
    setErrors(next)
    if (next.password || next.confirm) return
    setError(null)
    setBusy(true)
    try {
      await gateway.auth.updatePassword(v.password)
      setV({ password: '', confirm: '' })
      toast.success('Contraseña actualizada')
    } catch (err) {
      setError(toAppError(err).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        icon={<KeyRound className="size-4" />}
        title="Cambiar contraseña"
        description="Si la olvida, use «¿Olvidó su contraseña?» en la pantalla de ingreso."
      />
      <form onSubmit={submit} noValidate className="grid gap-4 px-5 py-5 sm:grid-cols-2">
        {error && (
          <Alert tone="danger" className="sm:col-span-2">
            {error}
          </Alert>
        )}
        <InputField
          label="Nueva contraseña"
          type="password"
          autoComplete="new-password"
          value={v.password}
          onChange={(e) => setV({ ...v, password: e.target.value })}
          error={errors.password}
          hint={PASSWORD_HINT}
        />
        <InputField
          label="Confirmar contraseña"
          type="password"
          autoComplete="new-password"
          value={v.confirm}
          onChange={(e) => setV({ ...v, confirm: e.target.value })}
          error={errors.confirm}
        />
        <div className="sm:col-span-2">
          <Button type="submit" loading={busy} icon={<KeyRound className="size-4" />}>
            Guardar contraseña
          </Button>
        </div>
      </form>
    </Card>
  )
}

function SessionsCard() {
  const gateway = useGateway()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  async function closeOthers() {
    setBusy(true)
    try {
      await gateway.auth.signOutOthers()
      toast.success('Sesiones cerradas', 'Los demás dispositivos deberán ingresar nuevamente.')
    } catch (err) {
      toast.error('No se cerraron las sesiones', toAppError(err).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        icon={<MonitorX className="size-4" />}
        title="Sesiones"
        description={`La sesión se renueva automáticamente mientras se usa y se cierra tras ${IDLE_MINUTES} minutos sin actividad.`}
      />
      <div className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-700">
          Use esta opción si perdió un dispositivo o ingresó desde un equipo ajeno. Esta sesión se conserva.
        </p>
        <Button variant="secondary" loading={busy} icon={<MonitorX className="size-4" />} onClick={closeOthers}>
          Cerrar sesión en otros dispositivos
        </Button>
      </div>
    </Card>
  )
}
