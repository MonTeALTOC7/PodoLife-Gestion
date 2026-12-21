import { useMemo, useState } from 'react'
import { useBranches, useWarehouses } from '@/data/queries'
import type { Branch, Warehouse } from '@/types/domain'

/**
 * Sucursal y almacén de venta: si solo existe uno, se selecciona automáticamente y la interfaz
 * no pregunta. Los almacenes clínicos nunca venden.
 */
export function useSalePoint() {
  const branches = useBranches()
  const warehouses = useWarehouses()
  const activeBranches = useMemo(() => (branches.data ?? []).filter((b) => b.isActive), [branches.data])
  const [branchChoice, setBranchId] = useState<string | null>(null)
  const branch: Branch | null = activeBranches.find((b) => b.id === branchChoice) ?? activeBranches[0] ?? null

  const saleWarehouses = useMemo(
    () =>
      (warehouses.data ?? [])
        .filter((w) => w.isActive && w.branchId === branch?.id && w.purpose !== 'clinico')
        .sort((a, b) => Number(b.purpose === 'venta') - Number(a.purpose === 'venta') || a.name.localeCompare(b.name)),
    [warehouses.data, branch?.id],
  )
  const [warehouseChoice, setWarehouseId] = useState<string | null>(null)
  const warehouse: Warehouse | null = saleWarehouses.find((w) => w.id === warehouseChoice) ?? saleWarehouses[0] ?? null

  return {
    isPending: branches.isPending || warehouses.isPending,
    branches: activeBranches,
    branch,
    setBranchId,
    warehouses: saleWarehouses,
    warehouse,
    setWarehouseId,
  }
}
