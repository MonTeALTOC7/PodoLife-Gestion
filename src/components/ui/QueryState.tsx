import { RefreshCw, WifiOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { toAppError } from '@/data/errors'
import { Button } from './Button'
import { EmptyState } from './EmptyState'
import { TableSkeleton } from './Skeleton'

/** Muestra carga, error con reintento o el contenido de una consulta. */
export function QueryState<T>({
  query,
  children,
  loading,
}: {
  query: {
    data: T | undefined
    isPending: boolean
    isError: boolean
    error: unknown
    refetch: () => unknown
    isFetching: boolean
  }
  children: (data: T) => ReactNode
  loading?: ReactNode
}) {
  if (query.isPending) return <>{loading ?? <TableSkeleton />}</>
  if (query.isError || query.data === undefined) {
    const error = toAppError(query.error)
    return (
      <EmptyState
        compact
        icon={<WifiOff className="size-5" />}
        title="No se pudieron cargar los datos"
        description={error.message}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="size-4" />}
            loading={query.isFetching}
            onClick={() => query.refetch()}
          >
            Reintentar
          </Button>
        }
      />
    )
  }
  return <>{children(query.data)}</>
}
