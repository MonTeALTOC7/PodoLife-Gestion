import { createContext, use } from 'react'

export interface ShellApi {
  openPalette(): void
  openShortcuts(): void
  openDrawer(): void
  openQuickActions(): void
}

export const ShellContext = createContext<ShellApi | null>(null)

export function useShell(): ShellApi {
  const api = use(ShellContext)
  if (!api) throw new Error('useShell debe usarse dentro de AppShell')
  return api
}
