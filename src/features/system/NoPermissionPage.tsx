import { ShieldAlert } from 'lucide-react'
import { Link } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { EmptyState } from '@/components/ui/EmptyState'
import { ROLE_LABEL } from '@/types/access'

/** Se muestra cuando se llega por enlace directo a una pantalla que el perfil no puede usar. */
export function NoPermissionPage() {
  const { access } = useAuth()
  return (
    <EmptyState
      icon={<ShieldAlert className="size-5" />}
      title="Esta pantalla no está disponible para su perfil"
      description={`Su perfil${access ? ` (${ROLE_LABEL[access.role]})` : ''} no tiene permiso para ver esta información. Si lo necesita, pídaselo a un administrador.`}
      actions={
        <Link
          to="/"
          className="inline-flex h-10 items-center rounded-lg bg-ink-900 px-4 text-sm font-medium text-white hover:bg-ink-800"
        >
          Volver al inicio
        </Link>
      }
    />
  )
}
