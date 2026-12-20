import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { useOpenFlags } from '../catalogs/review-flags'

/** Aviso en Inicio mientras queden datos de la carga inicial por completar o confirmar. */
export function PendingReviewNotice() {
  const { open } = useOpenFlags()
  if (open.length === 0) return null
  return (
    <Alert tone="warning" title="Catálogos por completar">
      La carga inicial dejó {open.length} {open.length === 1 ? 'dato pendiente' : 'datos pendientes'} (precios, tarifas,
      duraciones, salarios o comisiones que la fuente no trae o trae contradictorios).{' '}
      <Link to="/configuracion/pendientes" className="font-medium text-teal-700 underline underline-offset-4">
        Revisar pendientes
      </Link>
    </Alert>
  )
}
