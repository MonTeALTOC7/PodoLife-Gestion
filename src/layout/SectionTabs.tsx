import { ArrowLeft } from 'lucide-react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { useAuth } from '@/auth/AuthContext'
import { canOpenModule, getModule, moduleForPath, sectionForPath, sectionPath } from '@/navigation/modules'

/** Pestañas de la sección actual (p. ej. Caja y ventas: Ventas · Caja · Gastos). */
export function SectionTabs() {
  const { can } = useAuth()
  const section = sectionForPath(useLocation().pathname)
  const modules = section?.modules.filter((id) => canOpenModule(id, can)) ?? []
  if (!section || modules.length < 2) return null
  return (
    <nav aria-label={`Pantallas de ${section.label}`} className="-mx-1 mb-5 overflow-x-auto px-1">
      <ul className="flex w-max gap-1 rounded-xl bg-ink-100/70 p-1">
        {modules.map((id) => {
          const m = getModule(id)
          const Icon = m.icon
          return (
            <li key={id}>
              <NavLink
                to={m.path}
                className={({ isActive }) =>
                  cn(
                    'flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium whitespace-nowrap transition-colors',
                    isActive ? 'bg-surface text-teal-800 shadow-card' : 'text-ink-600 hover:text-ink-900',
                  )
                }
              >
                <Icon aria-hidden className="size-4" />
                {m.label}
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/**
 * Regreso a la pantalla anterior. Si se entró directo (sin historial en la aplicación),
 * vuelve a la pantalla de entrada de la sección o al Inicio.
 */
export function BackButton({ className }: { className?: string }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  if (pathname === '/' || pathname === '') return null
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) {
      navigate(-1)
      return
    }
    const section = sectionForPath(pathname)
    const entry = section ? sectionPath(section) : '/'
    const current = moduleForPath(pathname)
    navigate(current && pathname !== current.path ? current.path : entry === pathname ? '/' : entry)
  }
  return (
    <IconButton label="Volver" onClick={goBack} className={className}>
      <ArrowLeft className="size-5" />
    </IconButton>
  )
}
