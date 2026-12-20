import { UserRound, X } from 'lucide-react'
import { useId, useState } from 'react'
import { usePatientSearch } from '@/data/queries'
import { cn } from '@/lib/cn'
import type { Patient } from '@/types/domain'

export interface SelectedPatient {
  id: string
  name: string
  code: string
}

/**
 * Cliente de la venta: busca un paciente registrado o deja el nombre escrito como cliente
 * ocasional. Es opcional.
 */
export function PatientPicker({
  patient,
  onPatient,
  customerName,
  onCustomerName,
}: {
  patient: SelectedPatient | null
  onPatient: (patient: SelectedPatient | null) => void
  customerName: string
  onCustomerName: (name: string) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const text = customerName.trim()
  const search = usePatientSearch({ text, status: 'activos', offset: 0, limit: 6 })
  const results: Patient[] = text.length >= 2 ? (search.data?.rows ?? []) : []
  const showList = open && results.length > 0

  const choose = (p: Patient) => {
    onPatient({ id: p.id, name: p.fullName, code: p.code })
    onCustomerName('')
    setOpen(false)
  }

  if (patient) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2">
        <UserRound aria-hidden className="size-4 shrink-0 text-teal-700" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink-900">{patient.name}</p>
          <p className="text-xs text-ink-500">Paciente {patient.code}</p>
        </div>
        <button
          type="button"
          onClick={() => onPatient(null)}
          className="grid size-7 place-items-center rounded text-ink-500 hover:bg-teal-100 hover:text-ink-900"
          aria-label="Quitar paciente"
        >
          <X className="size-4" />
        </button>
      </div>
    )
  }

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        Cliente o paciente
      </label>
      <UserRound
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-500"
      />
      <input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        value={customerName}
        placeholder="Paciente o cliente (opcional)"
        onChange={(e) => {
          onCustomerName(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!showList) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(a + 1, results.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            choose(results[active]!)
          } else if (e.key === 'Escape') setOpen(false)
        }}
        className="h-10 w-full rounded-lg border border-line-strong bg-surface pr-3 pl-9 text-sm placeholder:text-ink-400 focus:border-teal-500 focus:ring-3 focus:ring-teal-500/20 focus:outline-none"
      />
      {showList && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Pacientes encontrados"
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-pop"
        >
          {results.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(p)
              }}
              className={cn(
                'cursor-pointer px-3 py-2 text-sm',
                i === active ? 'bg-teal-50 text-ink-900' : 'text-ink-800 hover:bg-ink-50',
              )}
            >
              <span className="font-medium">{p.fullName}</span>
              <span className="ml-2 text-xs text-ink-500">
                {p.code}
                {p.phone ? ` · ${p.phone}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {text.length > 0 && !showList && (
        <p className="mt-1 text-xs text-ink-500">Se registrará como cliente ocasional «{text}».</p>
      )}
    </div>
  )
}
