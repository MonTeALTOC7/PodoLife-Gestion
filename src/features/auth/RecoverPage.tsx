import { ArrowLeft, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { InputField } from '@/components/ui/Field'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { AuthLayout } from './AuthLayout'
import { resetRedirectUrl } from './password'

/** Solicitud del enlace de recuperación. No revela si el correo está registrado. */
export function RecoverPage() {
  const gateway = useGateway()
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setFieldError('Ingrese un correo válido.')
    setFieldError(null)
    setError(null)
    setSubmitting(true)
    try {
      await gateway.auth.requestPasswordReset(email.trim(), resetRedirectUrl())
      setSent(true)
    } catch (err) {
      setError(toAppError(err).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Recuperar contraseña</h1>
      {sent ? (
        <div className="mt-6 flex flex-col gap-4">
          <Alert tone="success" title="Solicitud registrada">
            Si el correo corresponde al administrador, recibirá un enlace para definir una nueva contraseña. El enlace
            vence en una hora y solo puede usarse una vez.
          </Alert>
          <p className="text-sm text-ink-600">Revise también la carpeta de correo no deseado.</p>
        </div>
      ) : (
        <>
          <p className="mt-1 text-sm text-ink-500">Le enviaremos un enlace al correo del administrador.</p>
          <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-4">
            {error && <Alert tone="danger">{error}</Alert>}
            <InputField
              label="Correo electrónico"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={fieldError ?? undefined}
              required
              autoFocus
            />
            <Button type="submit" size="lg" loading={submitting} icon={<Mail className="size-4" />} className="w-full">
              Enviar enlace
            </Button>
          </form>
        </>
      )}
      <Link
        to="/ingresar"
        className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 underline-offset-4 hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Volver a ingresar
      </Link>
    </AuthLayout>
  )
}
