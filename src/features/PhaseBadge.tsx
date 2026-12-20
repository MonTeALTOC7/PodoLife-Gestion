import { Badge } from '@/components/ui/Badge'
import type { AppModule } from '@/navigation/modules'

export function PhaseBadge({ module }: { module: AppModule }) {
  if (module.phase <= 1)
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
