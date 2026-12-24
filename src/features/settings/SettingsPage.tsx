import {
  Bell,
  Building2,
  ClipboardCheck,
  CreditCard,
  DatabaseZap,
  MapPin,
  Percent,
  ShieldCheck,
  Users,
  Warehouse,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, NavLink, useParams } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import type { Permission } from '@/types/access'
import { Alert } from '@/components/ui/Alert'
import { PageHeader } from '@/components/ui/PageHeader'
import { cn } from '@/lib/cn'
import { getModule } from '@/navigation/modules'
import { AccountSection } from './AccountSection'
import { ClinicSection } from './ClinicSection'
import { CommissionSection } from './CommissionSection'
import { ImportSection } from './ImportSection'
import { RemindersSection } from './RemindersSection'
import { ReviewSection } from './ReviewSection'
import { UsersSection } from './UsersSection'
import { BranchesSection, PaymentMethodsSection, WarehousesSection } from './sections'
import { useSite } from '@/features/site'

interface SettingsTab {
  slug: string
  label: string
  icon: ReactNode
  render: () => ReactNode
  /** Permiso para ver la pestaña (null: cualquier usuario). */
  permission: Permission | null
}

const SETTINGS_TABS: SettingsTab[] = [
  {
    slug: 'clinica',
    label: 'Clínica',
    icon: <Building2 className="size-4" />,
    render: () => <ClinicSection />,
    permission: 'settings.write',
  },
  {
    slug: 'sucursales',
    label: 'Sucursales',
    icon: <MapPin className="size-4" />,
    render: () => <BranchesSection />,
    permission: 'settings.write',
  },
  {
    slug: 'almacenes',
    label: 'Almacenes',
    icon: <Warehouse className="size-4" />,
    render: () => <WarehousesSection />,
    permission: 'settings.write',
  },
  {
    slug: 'medios-de-pago',
    label: 'Medios de pago',
    icon: <CreditCard className="size-4" />,
    render: () => <PaymentMethodsSection />,
    permission: 'settings.write',
  },
  {
    slug: 'comisiones',
    label: 'Comisiones',
    icon: <Percent className="size-4" />,
    render: () => <CommissionSection />,
    permission: 'settings.write',
  },
  {
    slug: 'recordatorios',
    label: 'Recordatorios',
    icon: <Bell className="size-4" />,
    render: () => <RemindersSection />,
    permission: 'settings.write',
  },
  {
    slug: 'pendientes',
    label: 'Datos por completar',
    icon: <ClipboardCheck className="size-4" />,
    render: () => <ReviewSection />,
    permission: 'settings.write',
  },
  {
    slug: 'carga-inicial',
    label: 'Datos iniciales',
    icon: <DatabaseZap className="size-4" />,
    render: () => <ImportSection />,
    permission: 'settings.write',
  },
  {
    slug: 'usuarios',
    label: 'Usuarios y permisos',
    icon: <Users className="size-4" />,
    render: () => <UsersSection />,
    permission: 'users.manage',
  },
  {
    slug: 'cuenta',
    label: 'Mi cuenta',
    icon: <ShieldCheck className="size-4" />,
    render: () => <AccountSection />,
    permission: null,
  },
]

const SITE_TABS = ['sucursales', 'almacenes']

export function SettingsPage() {
  const module = getModule('configuracion')
  const { seccion } = useParams()
  const { can } = useAuth()
  const site = useSite()
  const allowed = SETTINGS_TABS.filter((t) => t.permission === null || can(t.permission))
  // Con la sede y el almacén únicos ya configurados, su administración no aparece en el menú.
  const tabs = allowed.filter((t) => !site.settled || !SITE_TABS.includes(t.slug) || t.slug === seccion)
  const tab = tabs.find((t) => t.slug === seccion)
  const needsReview = SITE_TABS.includes(seccion ?? '') && (site.multiBranch || site.multiWarehouse)
  const entry = `/configuracion/${tabs[0]?.slug ?? 'cuenta'}`
  if (!seccion || !tab) return <Navigate to={entry} replace />

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={module.label} description={module.summary} />
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Secciones de configuración" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <ul className="flex gap-1 lg:flex-col">
            {tabs.map((t) => (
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
          {needsReview && (
            <Alert tone="warning" title="La clínica trabaja con una sede y un almacén central" className="mb-4">
              Hay más de uno activo. Traslade las existencias al principal y desactive los que no use.
            </Alert>
          )}
          {tab.render()}
        </section>
      </div>
    </div>
  )
}
