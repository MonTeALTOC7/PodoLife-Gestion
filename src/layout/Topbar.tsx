import { Keyboard, Menu, Search } from 'lucide-react'
import { useLocation } from 'react-router'
import { IconButton } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Kbd'
import { moduleForPath } from '@/navigation/modules'
import { ConnectionStatus } from './ConnectionStatus'
import { QuickActionsMenu } from './QuickActionsMenu'
import { useShell } from './ShellContext'

export function Topbar({
  quickOpen,
  onQuickOpenChange,
}: {
  quickOpen: boolean
  onQuickOpenChange: (open: boolean) => void
}) {
  const shell = useShell()
  const current = moduleForPath(useLocation().pathname)
  const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur supports-[backdrop-filter]:bg-canvas/75">
      <div className="flex h-16 items-center gap-3 px-4 md:px-6 lg:px-8">
        <IconButton label="Abrir menú" onClick={shell.openDrawer} className="md:hidden">
          <Menu className="size-5" />
        </IconButton>
        <p className="min-w-0 truncate font-display text-base font-semibold text-ink-900 md:hidden">
          {current?.label ?? 'Podo Life'}
        </p>

        <button
          type="button"
          onClick={shell.openPalette}
          className="hidden h-10 w-full max-w-md items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-left text-sm text-ink-500 transition-colors hover:border-ink-300 md:flex"
        >
          <Search aria-hidden className="size-4" />
          <span className="flex-1">Buscar módulo o acción…</span>
          <span className="flex items-center gap-1">
            <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>

        <div className="ml-auto flex items-center gap-2">
          <IconButton label="Buscar" onClick={shell.openPalette} className="md:hidden">
            <Search className="size-5" />
          </IconButton>
          <ConnectionStatus />
          <span className="hidden lg:block">
            <IconButton label="Atajos de teclado" onClick={shell.openShortcuts}>
              <Keyboard className="size-5" />
            </IconButton>
          </span>
          <QuickActionsMenu open={quickOpen} onOpenChange={onQuickOpenChange} />
        </div>
      </div>
    </header>
  )
}
