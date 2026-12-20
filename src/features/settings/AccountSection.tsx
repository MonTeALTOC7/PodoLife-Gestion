import { LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { useGateway } from '@/data/GatewayContext'

export function AccountSection() {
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
