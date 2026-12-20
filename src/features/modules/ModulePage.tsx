import { Check, Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { getModule, type ModuleId } from '@/navigation/modules'
import { IntentNotice } from '../IntentNotice'
import { PhaseBadge } from '../PhaseBadge'
import { MODULE_REQUIREMENTS, useReadiness } from '../readiness'
import { ReadinessList } from '../ReadinessList'

/** Plantilla para módulos de fases posteriores: estado vacío útil, alcance y requisitos reales. */
export function ModulePage({
  id,
  emptyTitle,
  emptyDescription,
  actions,
  children,
}: {
  id: ModuleId
  emptyTitle: string
  emptyDescription: string
  actions?: ReactNode
  children?: ReactNode
}) {
  const module = getModule(id)
  const Icon = module.icon
  const requirements = MODULE_REQUIREMENTS[id]
  const { checks } = useReadiness()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description={module.summary}
        actions={actions}
      />
      <IntentNotice module={module} />
      {children}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card>
          <EmptyState icon={<Icon className="size-6" />} title={emptyTitle} description={emptyDescription} />
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader
              headingLevel={2}
              title="Requisitos de configuración"
              description="Calculados con los datos actuales."
              icon={<Check className="size-4" />}
            />
            {requirements.length ? (
              <ReadinessList checks={requirements.map((r) => checks[r])} />
            ) : (
              <EmptyState compact icon={<Inbox className="size-5" />} title="Sin requisitos previos" />
            )}
          </Card>
          <Card>
            <CardHeader title="Alcance del módulo" description={`Según el plan maestro, fase ${module.phase}.`} />
            <ul className="grid gap-2 px-5 py-4 text-sm text-ink-700">
              {module.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-teal-500" />
                  {f}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
