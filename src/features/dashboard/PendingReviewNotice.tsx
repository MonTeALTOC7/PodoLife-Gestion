import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { useOpenFlags } from '../catalogs/review-flags'

/** Aviso en Inicio mientras queden datos de la carga inicial por completar o confirmar. */
export function PendingReviewNotice() {
  const { open } = useOpenFlags()
  if (open.length === 0) return null
  return (
    <Alert tone="warning" title="Catálogos por completar">
      Quedan {open.length} {open.length === 1 ? 'dato por completar' : 'datos por completar'} (precios, tarifas,
      duraciones, salarios o comisiones que faltaban o no estaban claros).{' '}
      <Link to="/configuracion/pendientes" className="font-medium text-teal-700 underline underline-offset-4">
        Revisar pendientes
      </Link>
    </Alert>
  )
}
