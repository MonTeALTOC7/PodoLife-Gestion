import { useBranches, useWarehouses } from '@/data/queries'

/**
 * La clínica trabaja con una sede y un almacén central: con ese caso, la interfaz no pregunta ni
 * repite sus nombres. El modelo de datos admite más; solo entonces vuelven a mostrarse.
 */
export function useSite() {
  const branches = useBranches()
  const warehouses = useWarehouses()
  const activeBranches = (branches.data ?? []).filter((b) => b.isActive)
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive)
  return {
    multiBranch: activeBranches.length > 1,
    multiWarehouse: activeWarehouses.length > 1,
    /** Configuración completa y normal: se oculta su administración. */
    settled: activeBranches.length === 1 && activeWarehouses.length === 1 && activeWarehouses[0]!.purpose === 'general',
  }
}
