import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { getModule } from '@/navigation/modules'
import { PhaseBadge } from '../PhaseBadge'
import { PosScreen } from './PosScreen'
import { SaleDialog } from './SaleDialog'
import { SalesHistory } from './SalesHistory'

type View = 'cobrar' | 'historial'

const VIEWS = [
  { value: 'cobrar', label: 'Cobrar' },
  { value: 'historial', label: 'Ventas realizadas' },
] as const

export function VentasPage() {
  const module = getModule('ventas')
  const [params, setParams] = useSearchParams()
  const view: View = params.get('vista') === 'historial' ? 'historial' : 'cobrar'
  const [opened, setOpened] = useState<{ id: string; justCreated: boolean } | null>(null)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description="Elija servicios y productos, identifique al paciente y cobre en una sola pantalla."
        actions={
          <SegmentedControl
            label="Vista de ventas"
            value={view}
            options={VIEWS}
            onChange={(v) => setParams(v === 'historial' ? { vista: 'historial' } : {}, { replace: true })}
          />
        }
      />
      {view === 'cobrar' ? (
        <PosScreen onSold={(id) => setOpened({ id, justCreated: true })} />
      ) : (
        <SalesHistory onOpen={(id) => setOpened({ id, justCreated: false })} />
      )}
      <SaleDialog saleId={opened?.id ?? null} justCreated={opened?.justCreated} onClose={() => setOpened(null)} />
    </div>
  )
}
