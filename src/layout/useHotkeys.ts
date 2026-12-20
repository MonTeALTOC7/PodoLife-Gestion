import { useEffect, useRef } from 'react'

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export interface HotkeyHandlers {
  onPalette(): void
  onShortcuts(): void
  onNew(): void
  onGo(key: string): boolean
}

/**
 * Atajos globales: Ctrl/⌘+K (buscar), «?» (ayuda), «n» (nuevo), «g» + tecla (ir a módulo).
 */
export function useHotkeys(handlers: HotkeyHandlers) {
  const ref = useRef(handlers)
  useEffect(() => {
    ref.current = handlers
  })
  const pendingGo = useRef<number | null>(null)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const h = ref.current
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        h.onPalette()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return
      if (document.querySelector('dialog[open]')) return

      if (pendingGo.current !== null) {
        window.clearTimeout(pendingGo.current)
        pendingGo.current = null
        if (h.onGo(event.key.toLowerCase())) event.preventDefault()
        return
      }
      if (event.key === '?') {
        event.preventDefault()
        h.onShortcuts()
      } else if (event.key === 'g') {
        pendingGo.current = window.setTimeout(() => {
          pendingGo.current = null
        }, 1200)
      } else if (event.key === 'n') {
        event.preventDefault()
        h.onNew()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
