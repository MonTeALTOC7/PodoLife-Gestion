import { Badge } from '@/components/ui/Badge'
import { CURRENT_PHASE, type AppModule } from '@/navigation/modules'

export function PhaseBadge({ module }: { module: AppModule }) {
  if (module.phase <= CURRENT_PHASE)
    return (
      <Badge tone="success" dot>
        Operativo
      </Badge>
    )
  return (
    <Badge tone="warning" dot>
      En preparación · Fase {module.phase}
    </Badge>
  )
}
