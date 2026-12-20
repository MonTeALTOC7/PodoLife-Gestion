import { ChevronsLeft, ChevronsRight, LogOut } from 'lucide-react'
import { NavLink } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'
import { cn } from '@/lib/cn'
import { CURRENT_PHASE, groupedModules, type AppModule } from '@/navigation/modules'

export function ModuleNavLink({
  module,
  collapsed = false,
  onNavigate,
}: {
  module: AppModule
  collapsed?: boolean
  onNavigate?: () => void
}) {
  const Icon = module.icon
  return (
    <NavLink
      to={module.path}
      end={module.path === '/'}
      onClick={onNavigate}
      title={collapsed ? module.label : undefined}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-3 rounded-lg text-sm font-medium transition-colors',
          collapsed ? 'h-10 justify-center' : 'h-9 px-3',
          isActive ? 'bg-white/12 text-white' : 'text-ink-200 hover:bg-white/6 hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span aria-hidden className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full bg-teal-400" />
          )}
          <Icon
            aria-hidden
            className={cn(
              'size-[1.125rem] shrink-0',
              isActive ? 'text-teal-200' : 'text-ink-300 group-hover:text-ink-100',
            )}
          />
          <span className={cn('truncate', collapsed && 'sr-only')}>{module.label}</span>
          {!collapsed && module.phase > CURRENT_PHASE && (
            <span
              className="ml-auto rounded px-1.5 py-px text-[0.625rem] font-semibold tracking-wide text-ink-300 ring-1 ring-white/12"
              title={`Operativo en la fase ${module.phase}`}
            >
              F{module.phase}
            </span>
          )}
        </>
      )}
    </NavLink>
  )
}

export function ModuleNavList({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Módulos" className="flex flex-col gap-5">
      {groupedModules().map(({ group, label, modules }) => (
        <div key={group}>
          <p
            className={cn(
              'mb-1.5 px-3 text-[0.6875rem] font-semibold tracking-[0.12em] text-ink-400 uppercase',
              collapsed && 'sr-only',
            )}
          >
            {label}
          </p>
          <ul className="flex flex-col gap-0.5">
            {modules.map((m) => (
              <li key={m.id}>
                <ModuleNavLink module={m} collapsed={collapsed} onNavigate={onNavigate} />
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
        collapsed ? 'w-[4.5rem]' : 'w-64',
      )}
      aria-label="Barra lateral"
    >
      <div className={cn('flex h-16 items-center border-b border-white/8', collapsed ? 'justify-center' : 'px-5')}>
        <BrandLogo variant="light" compact={collapsed} />
      </div>
      <div className={cn('min-h-0 flex-1 overflow-y-auto py-4', collapsed ? 'px-2' : 'px-3')}>
        <ModuleNavList collapsed={collapsed} />
      </div>
      <div className={cn('border-t border-white/8 py-3', collapsed ? 'px-2' : 'px-3')}>
        {!collapsed && user && (
          <div className="mb-2 px-3">
            <p className="text-[0.6875rem] tracking-wide text-ink-400 uppercase">Administrador</p>
            <p className="truncate text-sm text-ink-100" title={user.email}>
              {user.email}
            </p>
          </div>
        )}
        <div className={cn('flex gap-1', collapsed ? 'flex-col items-center' : 'items-center')}>
          <button
            type="button"
            onClick={() => void signOut()}
            className={cn(
              'flex h-9 items-center gap-2 rounded-lg text-sm text-ink-200 hover:bg-white/6 hover:text-white',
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
            className="grid size-9 place-items-center rounded-lg text-ink-300 hover:bg-white/6 hover:text-white"
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
        </div>
      </div>
    </aside>
  )
}
