import { CalendarRange } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { presetRange, type PeriodValue } from '@/lib/period'

const OPTIONS = [
  { value: 'hoy', label: 'Hoy' },
  { value: 'semana', label: 'Esta semana' },
  { value: 'mes', label: 'Este mes' },
  { value: 'personalizado', label: 'Otro período' },
] as const

const dateInput =
  'h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm focus:border-teal-500 focus:ring-3 focus:ring-teal-500/20 focus:outline-none'

/** Selector de período sencillo: hoy, esta semana, este mes u otro rango de fechas. */
export function PeriodPicker({ value, onChange }: { value: PeriodValue; onChange: (value: PeriodValue) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl
        label="Período"
        value={value.preset}
        options={OPTIONS}
        onChange={(preset) =>
          onChange(preset === 'personalizado' ? { ...value, preset } : { preset, ...presetRange(preset) })
        }
      />
      {value.preset === 'personalizado' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <CalendarRange aria-hidden className="size-4 text-ink-500" />
          <label className="flex items-center gap-1.5">
            <span className="text-ink-600">Desde</span>
            <input
              type="date"
              className={dateInput}
              value={value.from}
              max={value.to}
              onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-ink-600">Hasta</span>
            <input
              type="date"
              className={dateInput}
              value={value.to}
              min={value.from}
              onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  )
}
