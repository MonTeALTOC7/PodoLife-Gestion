import { CornerDownLeft, Plus, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/auth/AuthContext'
import { Kbd } from '@/components/ui/Kbd'
import { cn } from '@/lib/cn'
import { normalizeSearch } from '@/lib/format'
import {
  MODULES,
  allowedQuickActions,
  canOpenModule,
  getModule,
  quickActionHref,
  type CanFn,
} from '@/navigation/modules'

interface PaletteItem {
  id: string
  label: string
  hint: string
  href: string
  icon: ReactNode
  keywords: string
  section: 'Acciones rápidas' | 'Módulos'
}

function buildItems(can: CanFn): PaletteItem[] {
  const actions: PaletteItem[] = allowedQuickActions(can).map((a) => {
    const m = getModule(a.module)
    return {
      id: `accion-${a.id}`,
      label: a.label,
      hint: m.label,
      href: quickActionHref(a),
      icon: <Plus className="size-4" />,
      keywords: normalizeSearch(`${a.label} ${m.label} nuevo nueva registrar`),
      section: 'Acciones rápidas',
    }
  })
  const modules: PaletteItem[] = MODULES.filter((m) => canOpenModule(m.id, can)).map((m) => {
    const Icon = m.icon
    return {
      id: `modulo-${m.id}`,
      label: m.label,
      hint: m.summary,
      href: m.path,
      icon: <Icon className="size-4" />,
      keywords: normalizeSearch(`${m.label} ${m.summary} ${m.features.join(' ')}`),
      section: 'Módulos',
    }
  })
  return [...actions, ...modules]
}

/** Búsqueda global (Ctrl/⌘+K): módulos y acciones rápidas. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const { can } = useAuth()
  const all = useMemo(() => buildItems(can), [can])

  const results = useMemo(() => {
    const q = normalizeSearch(query)
    if (!q) return all
    const terms = q.split(/\s+/)
    return all.filter((item) => terms.every((t) => item.keywords.includes(t)))
  }, [all, query])

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      setQuery('')
      setActive(0)
      d.showModal()
      requestAnimationFrame(() => inputRef.current?.focus())
    }
    if (!open && d.open) d.close()
  }, [open])

  function go(item: PaletteItem | undefined) {
    if (!item) return
    onClose()
    navigate(item.href)
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(i + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(results[active])
    }
  }

  const activeId = results[active] ? `${listId}-${results[active].id}` : undefined

  return (
    <dialog
      ref={ref}
      aria-label="Buscar módulos y acciones"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      className="mx-auto mt-[12vh] w-[calc(100vw-2rem)] max-w-xl overflow-visible bg-transparent p-0 open:animate-slide-up"
    >
      {open && (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-pop">
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search aria-hidden className="size-5 text-ink-500" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={activeId}
              aria-autocomplete="list"
              aria-label="Buscar"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActive(0)
              }}
              onKeyDown={onKeyDown}
              placeholder="Buscar módulo o acción…"
              className="h-14 flex-1 bg-transparent text-base placeholder:text-ink-400 focus:outline-none"
            />
            <Kbd>Esc</Kbd>
          </div>
          <ul id={listId} role="listbox" aria-label="Resultados" className="max-h-[50vh] overflow-y-auto p-2">
            {results.length === 0 && (
              <li className="px-3 py-8 text-center text-sm text-ink-500">Sin resultados para «{query}».</li>
            )}
            {results.map((item, index) => {
              const header = item.section !== results[index - 1]?.section ? item.section : null
              return (
                <li key={item.id} role="presentation">
                  {header && (
                    <p
                      role="presentation"
                      className="px-3 pt-2 pb-1 text-[0.6875rem] font-semibold tracking-wide text-ink-500 uppercase"
                    >
                      {header}
                    </p>
                  )}
                  <div
                    id={`${listId}-${item.id}`}
                    role="option"
                    aria-selected={index === active}
                    onMouseMove={() => setActive(index)}
                    onClick={() => go(item)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5',
                      index === active ? 'bg-teal-50' : 'hover:bg-ink-50',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'grid size-8 place-items-center rounded-lg',
                        index === active ? 'bg-teal-100 text-teal-800' : 'bg-ink-100 text-ink-600',
                      )}
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-900">{item.label}</span>
                      <span className="block truncate text-xs text-ink-500">{item.hint}</span>
                    </span>
                    {index === active && <CornerDownLeft aria-hidden className="size-4 text-ink-500" />}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </dialog>
  )
}
