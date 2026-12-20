import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { queryKeys } from '@/data/queries'
import { useGateway } from '@/data/GatewayContext'

export type ConnectionState = 'offline' | 'checking' | 'online' | 'error'

function subscribe(callback: () => void) {
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)
  return () => {
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

export function useNavigatorOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  )
}

/** Estado de conexión: red del dispositivo + verificación periódica de la fuente de datos. */
export function useConnectionStatus(): ConnectionState {
  const gateway = useGateway()
  const online = useNavigatorOnline()
  const ping = useQuery({
    queryKey: queryKeys.ping,
    queryFn: async () => {
      await gateway.ping()
      return Date.now()
    },
    refetchInterval: 60_000,
    retry: false,
    enabled: online,
  })
  if (!online) return 'offline'
  if (ping.isPending) return 'checking'
  if (ping.isError) return 'error'
  return 'online'
}
