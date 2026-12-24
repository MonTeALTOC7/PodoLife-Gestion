import { LogOut, Menu, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { NavLink, useLocation } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { allowedMobileTabs } from '@/navigation/modules'
import { ModuleNavList } from './Sidebar'

/** Barra inferior del teléfono: Inicio, Agenda, Cobrar, Pacientes y «Más». */
export function MobileTabBar({ onMore }: { onMore: () => void }) {
  const { can } = useAuth()
  const primary = allowedMobileTabs(can)
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${primary.length + 1}, minmax(0, 1fr))` }}>
        {primary.map((m) => {
          const Icon = m.icon
          return (
            <li key={m.id}>
              <NavLink
                to={m.path}
                end={m.path === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium',
                    isActive ? 'text-teal-700' : 'text-ink-500',
                  )
                }
              >
                <Icon aria-hidden className="size-5" />
                {m.label}
              </NavLink>
            </li>
          )
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            className="flex h-16 w-full flex-col items-center justify-center gap-1 text-xs font-medium text-ink-500"
          >
            <Menu aria-hidden className="size-5" />
            Más
          </button>
        </li>
      </ul>
    </nav>
  )
}

/** Panel lateral con todos los módulos (teléfono y tablet). */
export function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { user, signOut } = useAuth()
  const location = useLocation()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  // Cerrar al cambiar de ruta.
  const lastPath = useRef(location.pathname)
  useEffect(() => {
    if (lastPath.current !== location.pathname) {
      lastPath.current = location.pathname
      onClose()
    }
  }, [location.pathname, onClose])

  return (
    <dialog
      ref={ref}
      aria-label="Menú de módulos"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      className="m-0 h-dvh max-h-none w-[min(20rem,85vw)] max-w-none bg-transparent p-0 open:animate-slide-in-left"
    >
      {open && (
        <div className="flex h-full flex-col bg-ink-900 text-white">
          <div className="flex h-16 items-center justify-between border-b border-white/8 px-5">
            <BrandLogo variant="light" />
            <IconButton
              label="Cerrar menú"
              onClick={onClose}
              className="text-ink-200 hover:bg-white/10 hover:text-white"
            >
              <X className="size-5" />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <ModuleNavList onNavigate={onClose} />
          </div>
          <div className="border-t border-white/8 px-3 py-3">
            {user && <p className="mb-2 truncate px-3 text-sm text-ink-200">{user.email}</p>}
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-sm text-ink-200 hover:bg-white/6 hover:text-white"
            >
              <LogOut aria-hidden className="size-4" /> Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
