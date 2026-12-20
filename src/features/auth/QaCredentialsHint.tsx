import { Alert } from '@/components/ui/Alert'
import { QA_CREDENTIALS } from '@/data/qa-gateway'

export function QaCredentialsHint() {
  return (
    <Alert tone="warning" title="Credenciales de QA" className="mt-4">
      <span className="block">Correo: {QA_CREDENTIALS.email}</span>
      <span className="block">Contraseña: {QA_CREDENTIALS.password}</span>
    </Alert>
  )
}
