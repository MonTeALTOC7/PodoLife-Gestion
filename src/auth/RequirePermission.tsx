import type { ReactNode } from 'react'
import { NoPermissionPage } from '@/features/system/NoPermissionPage'
import type { Permission } from '@/types/access'
import { useAuth } from './AuthContext'

/** Protege una ruta según el permiso del perfil. Es una ayuda de la interfaz: el backend decide siempre. */
export function RequirePermission({ permission, children }: { permission: Permission | null; children: ReactNode }) {
  const { can } = useAuth()
  if (permission !== null && !can(permission)) return <NoPermissionPage />
  return <>{children}</>
}
