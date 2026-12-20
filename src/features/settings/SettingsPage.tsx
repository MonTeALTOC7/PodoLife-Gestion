import {
  Bell,
  Building2,
  ClipboardCheck,
  CreditCard,
  DatabaseZap,
  MapPin,
  Percent,
  ShieldCheck,
  Warehouse,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, NavLink, useParams } from 'react-router'
import { PageHeader } from '@/components/ui/PageHeader'
import { cn } from '@/lib/cn'
import { getModule } from '@/navigation/modules'
import { PhaseBadge } from '../PhaseBadge'
import { AccountSection } from './AccountSection'
import { ClinicSection } from './ClinicSection'
import { CommissionSection } from './CommissionSection'
import { ImportSection } from './ImportSection'
import { RemindersSection } from './RemindersSection'
import { ReviewSection } from './ReviewSection'
import { BranchesSection, PaymentMethodsSection, WarehousesSection } from './sections'

interface SettingsTab {
  slug: string
  label: string
  icon: ReactNode
  render: () => ReactNode
}

const SETTINGS_TABS: SettingsTab[] = [
  { slug: 'clinica', label: 'Clínica', icon: <Building2 className="size-4" />, render: () => <ClinicSection /> },
  { slug: 'sucursales', label: 'Sucursales', icon: <MapPin className="size-4" />, render: () => <BranchesSection /> },
  {
    slug: 'almacenes',
    label: 'Almacenes',
    icon: <Warehouse className="size-4" />,
    render: () => <WarehousesSection />,
  },
  {
    slug: 'medios-de-pago',
    label: 'Medios de pago',
    icon: <CreditCard className="size-4" />,
    render: () => <PaymentMethodsSection />,
  },
  {
    slug: 'comisiones',
    label: 'Comisiones',
    icon: <Percent className="size-4" />,
    render: () => <CommissionSection />,
  },
  {
    slug: 'recordatorios',
    label: 'Recordatorios',
    icon: <Bell className="size-4" />,
    render: () => <RemindersSection />,
  },
  {
    slug: 'pendientes',
    label: 'Pendientes de carga',
    icon: <ClipboardCheck className="size-4" />,
    render: () => <ReviewSection />,
  },
  {
    slug: 'carga-inicial',
    label: 'Carga inicial',
    icon: <DatabaseZap className="size-4" />,
    render: () => <ImportSection />,
  },
  {
    slug: 'cuenta',
    label: 'Administrador',
    icon: <ShieldCheck className="size-4" />,
    render: () => <AccountSection />,
  },
]

export function SettingsPage() {
  const module = getModule('configuracion')
  const { seccion } = useParams()
  const tab = SETTINGS_TABS.find((t) => t.slug === seccion)
  if (!seccion) return <Navigate to="/configuracion/clinica" replace />
  if (!tab) return <Navigate to="/configuracion/clinica" replace />

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow={<PhaseBadge module={module} />} title={module.label} description={module.summary} />
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Secciones de configuración" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <ul className="flex gap-1 lg:flex-col">
            {SETTINGS_TABS.map((t) => (
              <li key={t.slug} className="shrink-0">
                <NavLink
                  to={`/configuracion/${t.slug}`}
                  className={({ isActive }) =>
                    cn(
                      'flex h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors',
                      isActive
                        ? 'bg-surface text-ink-900 shadow-card ring-1 ring-line'
                        : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900',
                    )
                  }
                >
                  <span aria-hidden className="text-teal-700">
                    {t.icon}
                  </span>
                  {t.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <section aria-label={tab.label} className="min-w-0">
          {tab.render()}
        </section>
      </div>
    </div>
  )
}
