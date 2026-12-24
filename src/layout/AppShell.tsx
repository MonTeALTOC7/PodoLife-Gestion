import { useAuth } from '@/auth/AuthContext'
import { useCallback, useMemo, useState } from 'react'
import { Outlet, useNavigate } from 'react-router'
import { useIdleSignOut } from '@/auth/useIdleSignOut'
import { useSettings } from '@/data/queries'
import { MODULES, canOpenModule } from '@/navigation/modules'
import { CommandPalette } from './CommandPalette'
import { MobileDrawer, MobileTabBar } from './MobileNav'
import { QaBanner } from './QaBanner'
import { SectionTabs } from './SectionTabs'
import { ShellContext, type ShellApi } from './ShellContext'
import { ShortcutsDialog } from './ShortcutsDialog'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { useHotkeys } from './useHotkeys'
import { useRealtimeSync } from './useRealtimeSync'

const COLLAPSE_KEY = 'podolife-sidebar-collapsed'

function readCollapsed(): boolean {
  try {
    const saved = localStorage.getItem(COLLAPSE_KEY)
    if (saved !== null) return saved === '1'
  } catch {
    /* sin almacenamiento */
  }
  // Tablet: menú compacto por defecto; escritorio: expandido.
  return typeof window !== 'undefined' && window.innerWidth < 1024
}

export function AppShell() {
  const { can } = useAuth()
  // Los datos de la clínica encabezan cualquier documento: se cargan antes de la primera impresión.
  useSettings()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)

  const toggleCollapsed = () =>
    setCollapsed((value) => {
      const next = !value
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0')
      } catch {
        /* sin almacenamiento */
      }
      return next
    })

  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  const shell = useMemo<ShellApi>(
    () => ({
      openPalette: () => setPaletteOpen(true),
      openShortcuts: () => setShortcutsOpen(true),
      openDrawer: () => setDrawerOpen(true),
      openQuickActions: () => setQuickOpen(true),
    }),
    [],
  )

  useRealtimeSync()
  useIdleSignOut()

  useHotkeys({
    onPalette: () => setPaletteOpen(true),
    onShortcuts: () => setShortcutsOpen(true),
    onNew: () => setQuickOpen(true),
    onGo: (key) => {
      const target = MODULES.find((m) => m.hotkey === key && canOpenModule(m.id, can))
      if (!target) return false
      navigate(target.path)
      return true
    },
  })

  return (
    <ShellContext value={shell}>
      <a
        href="#contenido"
        className="sr-only z-[80] rounded-lg bg-ink-900 px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Saltar al contenido
      </a>
      <div className="flex min-h-dvh">
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
        <div className="flex min-w-0 flex-1 flex-col">
          <QaBanner />
          <Topbar quickOpen={quickOpen} onQuickOpenChange={setQuickOpen} />
          <main
            id="contenido"
            tabIndex={-1}
            className="flex-1 px-4 pt-6 pb-28 focus:outline-none md:px-6 md:pb-10 lg:px-8"
          >
            <div className="mx-auto w-full max-w-[90rem]">
              <SectionTabs />
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      <MobileTabBar onMore={() => setDrawerOpen(true)} />
      <MobileDrawer open={drawerOpen} onClose={closeDrawer} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </ShellContext>
  )
}
