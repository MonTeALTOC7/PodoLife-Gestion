import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { resolveSupabaseConfig } from '@/config/env'
import type { DataGateway } from '@/data/gateway'
import { ConfigMissingScreen } from '@/features/auth/StatusScreens'
import './styles.css'

async function bootstrap() {
  const root = createRoot(document.getElementById('root')!)
  let gateway: DataGateway

  // Comparación literal para que el build de producción elimine el código de QA.
  if (import.meta.env.MODE === 'qa') {
    // Datos ficticios: este módulo solo existe en el bundle de QA.
    const { createQaGateway } = await import('@/data/qa-gateway')
    gateway = createQaGateway()
  } else {
    const config = resolveSupabaseConfig(import.meta.env)
    if (!config.ok) {
      root.render(
        <StrictMode>
          <ConfigMissingScreen issues={config.issues} />
        </StrictMode>,
      )
      return
    }
    const { createSupabaseGateway } = await import('@/data/supabase-gateway')
    gateway = createSupabaseGateway(config.config)
  }

  root.render(
    <StrictMode>
      <App gateway={gateway} />
    </StrictMode>,
  )
}

void bootstrap()
