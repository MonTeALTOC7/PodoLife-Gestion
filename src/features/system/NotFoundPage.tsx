import { Compass } from 'lucide-react'
import { Link } from 'react-router'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'

export function NotFoundPage() {
  return (
    <Card>
      <EmptyState
        icon={<Compass className="size-6" />}
        title="Página no encontrada"
        description="La dirección no corresponde a ningún módulo."
        actions={
          <Link to="/" className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline">
            Volver al inicio
          </Link>
        }
      />
    </Card>
  )
}
