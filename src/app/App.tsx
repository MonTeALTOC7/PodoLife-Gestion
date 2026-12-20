import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { RouterProvider } from 'react-router'
import { AuthProvider } from '@/auth/AuthContext'
import { PrintProvider } from '@/components/print/PrintProvider'
import { ToastProvider } from '@/components/ui/Toast'
import { AppError } from '@/data/errors'
import type { DataGateway } from '@/data/gateway'
import { GatewayProvider } from '@/data/GatewayContext'
import { UpdatePrompt } from '@/layout/UpdatePrompt'
import { createAppRouter } from './router'

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        // No reintentar errores de permisos o validación; sí fallos transitorios de red.
        retry: (count, error) =>
          !(error instanceof AppError && error.kind !== 'network' && error.kind !== 'unknown') && count < 2,
      },
      mutations: { retry: false },
    },
  })
}

export function App({ gateway }: { gateway: DataGateway }) {
  const [queryClient] = useState(createQueryClient)
  const [router] = useState(createAppRouter)
  return (
    <GatewayProvider gateway={gateway}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <PrintProvider>
            <AuthProvider>
              <RouterProvider router={router} />
              <UpdatePrompt />
            </AuthProvider>
          </PrintProvider>
        </ToastProvider>
      </QueryClientProvider>
    </GatewayProvider>
  )
}
