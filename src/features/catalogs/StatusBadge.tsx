import { Badge } from '@/components/ui/Badge'

export function ActiveBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge tone="success" dot>
      Activo
    </Badge>
  ) : (
    <Badge tone="neutral" dot>
      Inactivo
    </Badge>
  )
}

export function PendingBadge({ children = 'Pendiente' }: { children?: string }) {
  return <Badge tone="warning">{children}</Badge>
}
