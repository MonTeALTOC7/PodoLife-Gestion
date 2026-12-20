import { createContext, use, type ReactNode } from 'react'
import type { DataGateway } from './gateway'

const GatewayContext = createContext<DataGateway | null>(null)

export function GatewayProvider({ gateway, children }: { gateway: DataGateway; children: ReactNode }) {
  return <GatewayContext value={gateway}>{children}</GatewayContext>
}

export function useGateway(): DataGateway {
  const gateway = use(GatewayContext)
  if (!gateway) throw new Error('useGateway debe usarse dentro de GatewayProvider')
  return gateway
}
