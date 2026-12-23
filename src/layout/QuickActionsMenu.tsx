import { useAuth } from '@/auth/AuthContext'
import { ChevronDown, Plus } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Kbd'
import { allowedQuickActions, getModule, quickActionHref } from '@/navigation/modules'

/** Menú «Nuevo»: nueva cita, cobro, compra, gasto, entrada de inventario. */
export function QuickActionsMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { can } = useAuth()
  const actions = allowedQuickActions(can)
  const navigate = useNavigate()
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (!open) return
    itemsRef.current[0]?.focus()
    function onPointer(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) onOpenChange(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open, onOpenChange])

  function onMenuKey(e: React.KeyboardEvent) {
    const items = itemsRef.current.filter(Boolean) as HTMLButtonElement[]
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(index + 1) % items.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(index - 1 + items.length) % items.length]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onOpenChange(false)
    } else if (e.key === 'Tab') {
      onOpenChange(false)
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <Button
        variant="accent"
        icon={<Plus className="size-4" />}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => onOpenChange(!open)}
        className="max-md:px-2.5"
      >
        <span className="max-md:sr-only">Nuevo</span>
        <ChevronDown aria-hidden className="size-4 opacity-80 max-md:hidden" />
      </Button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Acciones rápidas"
          onKeyDown={onMenuKey}
          className="absolute right-0 z-50 mt-2 w-64 animate-slide-up rounded-xl border border-line bg-surface p-1.5 shadow-pop"
        >
          {actions.map((action, i) => {
            const m = getModule(action.module)
            const Icon = m.icon
            return (
              <button
                key={action.id}
                ref={(el) => {
                  itemsRef.current[i] = el
                }}
                role="menuitem"
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  navigate(quickActionHref(action))
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-ink-800 hover:bg-ink-50 focus:bg-teal-50 focus:outline-none"
              >
                <Icon aria-hidden className="size-4 text-teal-700" />
                <span className="flex-1">{action.label}</span>
              </button>
            )
          })}
          <p className="mt-1 flex items-center gap-1.5 border-t border-line px-3 pt-2 pb-1 text-xs text-ink-500">
            Atajo <Kbd>N</Kbd>
          </p>
        </div>
      )}
    </div>
  )
}
