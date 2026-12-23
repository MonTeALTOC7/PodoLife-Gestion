import { ChevronsLeft, ChevronsRight, LogOut } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'
import { cn } from '@/lib/cn'
import {
  getSection,
  visibleGroupedModules,
  visibleSections,
  sectionForPath,
  sectionPath,
  type AppModule,
  type AppSection,
} from '@/navigation/modules'

const itemClass = (active: boolean, collapsed: boolean) =>
  cn(
    'group relative flex items-center gap-3 rounded-lg font-medium transition-colors',
    collapsed ? 'h-11 justify-center' : 'h-11 px-3 text-[0.9375rem]',
    active ? 'bg-white/12 text-white' : 'text-ink-200 hover:bg-white/6 hover:text-white',
  )

function ItemContent({
  icon: Icon,
  label,
  active,
  collapsed,
}: {
  icon: AppSection['icon']
  label: string
  active: boolean
  collapsed: boolean
}) {
  return (
    <>
      {active && <span aria-hidden className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-teal-400" />}
      <Icon
        aria-hidden
        className={cn('size-5 shrink-0', active ? 'text-teal-200' : 'text-ink-300 group-hover:text-ink-100')}
      />
      <span className={cn('truncate', collapsed && 'sr-only')}>{label}</span>
    </>
  )
}

/** Enlace a una sección; queda activa en cualquiera de sus pantallas. */
export function SectionNavLink({
  section,
  collapsed = false,
  onNavigate,
}: {
  section: AppSection
  collapsed?: boolean
  onNavigate?: () => void
}) {
  const active = sectionForPath(useLocation().pathname)?.id === section.id
  return (
    <Link
      to={sectionPath(section)}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? section.label : undefined}
      className={itemClass(active, collapsed)}
    >
      <ItemContent icon={section.icon} label={section.label} active={active} collapsed={collapsed} />
    </Link>
  )
}

/** Menú principal: seis secciones de trabajo. */
export function SectionNavList({ collapsed = false }: { collapsed?: boolean }) {
  const { can } = useAuth()
  return (
    <nav aria-label="Menú principal">
      <ul className="flex flex-col gap-1">
        {visibleSections(can)
          .filter((s) => s.id !== 'configuracion')
          .map((s) => (
            <li key={s.id}>
              <SectionNavLink section={s} collapsed={collapsed} />
            </li>
          ))}
      </ul>
    </nav>
  )
}

function ModuleNavLink({ module, onNavigate }: { module: AppModule; onNavigate?: () => void }) {
  const Icon = module.icon
  return (
    <NavLink
      to={module.path}
      end={module.path === '/'}
      onClick={onNavigate}
      className={({ isActive }) => itemClass(isActive, false)}
    >
      {({ isActive }) => <ItemContent icon={Icon} label={module.label} active={isActive} collapsed={false} />}
    </NavLink>
  )
}

/** Lista completa (menú «Más» del teléfono): cada sección con todas sus pantallas. */
export function ModuleNavList({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useAuth()
  return (
    <nav aria-label="Módulos" className="flex flex-col gap-4">
      {visibleGroupedModules(can).map(({ section, modules }) => (
        <div key={section.id}>
          {modules.length > 1 && (
            <p className="mb-1 px-3 text-[0.6875rem] font-semibold tracking-[0.12em] text-ink-400 uppercase">
              {section.label}
            </p>
          )}
          <ul className="flex flex-col gap-0.5">
            {modules.map((m) => (
              <li key={m.id}>
                <ModuleNavLink module={m} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { user, signOut } = useAuth()
  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col bg-ink-900 text-white transition-[width] duration-200 md:flex',
        collapsed ? 'w-[4.5rem]' : 'w-60',
      )}
      aria-label="Barra lateral"
    >
      <div className={cn('flex h-16 items-center border-b border-white/8', collapsed ? 'justify-center' : 'px-5')}>
        <BrandLogo variant="light" compact={collapsed} />
      </div>
      <div className={cn('min-h-0 flex-1 overflow-y-auto py-4', collapsed ? 'px-2' : 'px-3')}>
        <SectionNavList collapsed={collapsed} />
      </div>
      <div className={cn('border-t border-white/8 py-3', collapsed ? 'px-2' : 'px-3')}>
        <SectionNavLink section={getSection('configuracion')} collapsed={collapsed} />
        {!collapsed && user && (
          <p className="mt-2 truncate px-3 text-xs text-ink-300" title={user.email}>
            {user.email}
          </p>
        )}
        <div className={cn('mt-1 flex gap-1', collapsed ? 'flex-col items-center' : 'items-center')}>
          <button
            type="button"
            onClick={() => void signOut()}
            className={cn(
              'flex h-10 items-center gap-2 rounded-lg text-sm text-ink-200 hover:bg-white/6 hover:text-white',
              collapsed ? 'w-10 justify-center' : 'flex-1 px-3',
            )}
            title="Cerrar sesión"
          >
            <LogOut aria-hidden className="size-4" />
            <span className={cn(collapsed && 'sr-only')}>Cerrar sesión</span>
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
            title={collapsed ? 'Expandir menú' : 'Contraer menú'}
            className="grid size-10 place-items-center rounded-lg text-ink-300 hover:bg-white/6 hover:text-white"
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
        </div>
      </div>
    </aside>
  )
}
