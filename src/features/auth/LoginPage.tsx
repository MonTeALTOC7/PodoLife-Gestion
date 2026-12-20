import { LogIn } from 'lucide-react'
import { lazy, Suspense, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { peekSignOutReason } from '@/auth/activity'
import { useAuth } from '@/auth/AuthContext'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { InputField } from '@/components/ui/Field'
import { toAppError } from '@/data/errors'
import { AuthLayout } from './AuthLayout'

// Solo se incluye en el bundle de QA.
const QaCredentialsHint =
  import.meta.env.MODE === 'qa'
    ? lazy(() => import('./QaCredentialsHint').then((m) => ({ default: m.QaCredentialsHint })))
    : null

export function LoginPage() {
  const { status, signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { from?: string; reason?: 'inactividad' } | null
  const from = state?.from ?? '/'
  // El aviso de inactividad llega por el estado de navegación o, si otra redirección se adelantó, por la sesión.
  const [storedReason] = useState(peekSignOutReason)
  const reason = state?.reason ?? storedReason
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string }>({})
  const [submitting, setSubmitting] = useState(false)

  if (status === 'authorized') return <Navigate to={from} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const errs: typeof fieldError = {}
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) errs.email = 'Ingrese un correo válido.'
    if (!password) errs.password = 'Ingrese su contraseña.'
    setFieldError(errs)
    if (errs.email || errs.password) return
    setSubmitting(true)
    setError(null)
    try {
      await signIn(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(toAppError(err).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Ingresar</h1>
      <p className="mt-1 text-sm text-ink-500">Acceso exclusivo para el administrador autorizado.</p>
      {QaCredentialsHint && (
        <Suspense fallback={null}>
          <QaCredentialsHint />
        </Suspense>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-4">
        {reason === 'inactividad' && !error && (
          <Alert tone="info">La sesión se cerró por inactividad. Ingrese nuevamente.</Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <InputField
          label="Correo electrónico"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldError.email}
          required
          autoFocus
        />
        <InputField
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldError.password}
          required
        />
        <Button
          type="submit"
          size="lg"
          loading={submitting}
          icon={<LogIn className="size-4" />}
          className="mt-2 w-full"
        >
          Ingresar
        </Button>
      </form>
      <p className="mt-6 text-sm">
        <Link to="/recuperar" className="font-medium text-teal-700 underline-offset-4 hover:underline">
          ¿Olvidó su contraseña?
        </Link>
      </p>
    </AuthLayout>
  )
}
