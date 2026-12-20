import { KeyRound } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { InputField } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { AuthLayout } from './AuthLayout'
import { PASSWORD_HINT, passwordProblem } from './password'

/** Destino del enlace de recuperación: define la nueva contraseña en la sesión temporal del enlace. */
export function ResetPasswordPage() {
  const gateway = useGateway()
  const { status } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [recovery, setRecovery] = useState(false)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    const unsubscribe = gateway.auth.onPasswordRecovery(() => setRecovery(true))
    // Sin evento de recuperación ni sesión en unos segundos: el enlace venció o ya se usó.
    const timer = setTimeout(() => setExpired(true), 6000)
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [gateway])

  // Con sesión iniciada (enlace válido o administrador autenticado) se permite el cambio.
  const ready = recovery || status === 'authorized' || status === 'unauthorized'

  return (
    <AuthLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Nueva contraseña</h1>
      {ready ? (
        <ResetForm
          onDone={() => {
            toast.success('Contraseña actualizada', 'Use la nueva contraseña en sus próximos ingresos.')
            navigate('/', { replace: true })
          }}
        />
      ) : expired && status !== 'loading' ? (
        <div className="mt-6 flex flex-col gap-4">
          <Alert tone="warning" title="Enlace no válido">
            El enlace venció, ya se utilizó o se abrió en otro navegador. Solicite uno nuevo.
          </Alert>
          <Link to="/recuperar" className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline">
            Solicitar otro enlace
          </Link>
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink-500" role="status">
          Validando el enlace…
        </p>
      )}
    </AuthLayout>
  )
}

function ResetForm({ onDone }: { onDone: () => void }) {
  const gateway = useGateway()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const next: typeof errors = {}
    const problem = passwordProblem(password)
    if (problem) next.password = problem
    if (confirm !== password) next.confirm = 'Las contraseñas no coinciden.'
    setErrors(next)
    if (next.password || next.confirm) return
    setError(null)
    setSubmitting(true)
    try {
      await gateway.auth.updatePassword(password)
      onDone()
    } catch (err) {
      setError(toAppError(err).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <InputField
        label="Nueva contraseña"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.password}
        hint={PASSWORD_HINT}
        required
        autoFocus
      />
      <InputField
        label="Confirmar contraseña"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        error={errors.confirm}
        required
      />
      <Button type="submit" size="lg" loading={submitting} icon={<KeyRound className="size-4" />} className="w-full">
        Guardar contraseña
      </Button>
    </form>
  )
}
