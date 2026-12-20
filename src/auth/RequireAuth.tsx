import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { AuthErrorScreen, FullScreenLoader, NoAccessScreen } from '@/features/auth/StatusScreens'
import { useAuth } from './AuthContext'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  switch (status) {
    case 'loading':
      return <FullScreenLoader label="Verificando sesión…" />
    case 'signed-out':
      return <Navigate to="/ingresar" replace state={{ from: `${location.pathname}${location.search}` }} />
    case 'unauthorized':
      return <NoAccessScreen />
    case 'error':
      return <AuthErrorScreen />
    case 'authorized':
      return <>{children}</>
  }
}
