import { Badge } from '@/components/ui/Badge'
import type { AppointmentStatus } from '@/types/domain'
import { STATUS_LABELS } from './availability'
import { STATUS_TONES } from './status-style'

export function AppointmentStatusBadge({ status }: { status: AppointmentStatus }) {
  return (
    <Badge tone={STATUS_TONES[status]} dot>
      {STATUS_LABELS[status]}
    </Badge>
  )
}
