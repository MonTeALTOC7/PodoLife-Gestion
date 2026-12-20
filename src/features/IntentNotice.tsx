import { X } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { IconButton } from '@/components/ui/Button'
import { CURRENT_PHASE, QUICK_ACTIONS, type AppModule } from '@/navigation/modules'

/**
 * Aviso cuando se llega desde una acción rápida (?nuevo=…) a un módulo
 * cuyo registro aún no está habilitado. Nunca simula un registro.
 */
export function IntentNotice({ module }: { module: AppModule }) {
  const [params, setParams] = useSearchParams()
  const intent = params.get('nuevo')
  if (!intent || module.phase <= CURRENT_PHASE) return null
  const action = QUICK_ACTIONS.find((a) => a.module === module.id && a.intent === intent)
  if (!action) return null

  const dismiss = () => {
    const next = new URLSearchParams(params)
    next.delete('nuevo')
    setParams(next, { replace: true })
  }

  return (
    <Alert
      tone="info"
      title={`«${action.label}» se habilita en la fase ${module.phase}`}
      actions={
        <IconButton label="Cerrar aviso" size="sm" onClick={dismiss}>
          <X className="size-4" />
        </IconButton>
      }
    >
      El registro aún no está disponible: esta versión corresponde a la fase {CURRENT_PHASE}. Revise los requisitos de
      configuración de este módulo para tenerlo listo.
    </Alert>
  )
}
