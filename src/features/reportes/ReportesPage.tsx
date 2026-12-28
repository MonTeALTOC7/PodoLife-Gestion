import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { PeriodPicker } from '@/components/PeriodPicker'
import { initialPeriod, type PeriodValue } from '@/lib/period'
import { Card } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useBranches } from '@/data/queries'
import { getModule } from '@/navigation/modules'
import { CashReportView } from './CashReportView'
import { CommissionsReportView } from './CommissionsReportView'
import { InventoryReportView } from './InventoryReportView'
import { ManagementReportView } from './ManagementReportView'
import { PayrollReportView } from './PayrollReportView'
import { ProfitabilityReportView } from './ProfitabilityReportView'
import { PurchasesExpensesReportView } from './PurchasesExpensesReportView'
import { SalesReportView } from './SalesReportView'

type Tab = 'ventas' | 'gerencial' | 'rentabilidad' | 'caja' | 'inventario' | 'compras' | 'comisiones' | 'planilla'

const TABS = [
  { value: 'ventas', label: 'Ventas' },
  { value: 'gerencial', label: 'Gerencial', permission: 'finance.read' },
  { value: 'rentabilidad', label: 'Rentabilidad', permission: 'finance.read' },
  { value: 'caja', label: 'Caja', permission: 'cash.read' },
  { value: 'inventario', label: 'Inventario' },
  { value: 'compras', label: 'Compras y gastos' },
  { value: 'comisiones', label: 'Comisiones' },
  { value: 'planilla', label: 'Planilla', permission: 'payroll.read' },
] as const

export function ReportesPage() {
  const module = getModule('reportes')
  const [params, setParams] = useSearchParams()
  const { can } = useAuth()
  const tabs = TABS.filter((t) => !('permission' in t) || can(t.permission))
  const tab = (tabs.find((t) => t.value === params.get('ver'))?.value ?? 'ventas') as Tab
  const [period, setPeriod] = useState<PeriodValue>(() => initialPeriod('hoy'))
  const branches = useBranches()
  const activeBranches = (branches.data ?? []).filter((b) => b.isActive)
  const [branchId, setBranchId] = useState('')

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={module.label} description="Imprima, guarde en PDF o exporte a Excel." />
      <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            label="Tipo de reporte"
            value={tab}
            options={tabs}
            onChange={(v) => setParams(v === 'ventas' ? {} : { ver: v }, { replace: true })}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker value={period} onChange={setPeriod} />
          {activeBranches.length > 1 && !['comisiones', 'planilla', 'gerencial', 'rentabilidad'].includes(tab) && (
            <select
              aria-label="Sucursal"
              className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm focus:border-teal-500 focus:ring-3 focus:ring-teal-500/20 focus:outline-none"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">Todas las sucursales</option>
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </Card>
      {tab === 'ventas' && <SalesReportView from={period.from} to={period.to} branchId={branchId || null} />}
      {tab === 'inventario' && <InventoryReportView from={period.from} to={period.to} branchId={branchId || null} />}
      {tab === 'compras' && (
        <PurchasesExpensesReportView from={period.from} to={period.to} branchId={branchId || null} />
      )}
      {tab === 'comisiones' && <CommissionsReportView from={period.from} to={period.to} />}
      {tab === 'gerencial' && <ManagementReportView from={period.from} to={period.to} />}
      {tab === 'rentabilidad' && <ProfitabilityReportView from={period.from} to={period.to} />}
      {tab === 'caja' && <CashReportView from={period.from} to={period.to} branchId={branchId || null} />}
      {tab === 'planilla' && <PayrollReportView from={period.from} to={period.to} />}
    </div>
  )
}
