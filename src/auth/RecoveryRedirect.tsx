import { useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { useGateway } from '@/data/GatewayContext'

/**
 * Raíz de todas las rutas: si el enlace de recuperación de contraseña llega a cualquier dirección
 * (por ejemplo, la Site URL en lugar de /restablecer), se lleva al usuario a definir la nueva
 * contraseña en lugar de dejarlo dentro de la aplicación con la sesión temporal del enlace.
 */
export function RecoveryRedirect() {
  const gateway = useGateway()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()

  useEffect(
    () =>
      gateway.auth.onPasswordRecovery(() => {
        if (pathname !== '/restablecer') navigate({ pathname: '/restablecer', search }, { replace: true })
      }),
    [gateway, navigate, pathname, search],
  )
  return <Outlet />
}
