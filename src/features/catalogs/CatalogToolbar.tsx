import type { ReactNode } from 'react'
import { SearchInput } from '@/components/ui/SearchInput'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { STATUS_OPTIONS, type StatusFilter } from './status'

export function CatalogToolbar({
  search,
  onSearch,
  searchLabel,
  status,
  onStatus,
  extra,
}: {
  search: string
  onSearch: (v: string) => void
  searchLabel: string
  status: StatusFilter
  onStatus: (v: StatusFilter) => void
  extra?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-line px-5 py-4 lg:flex-row lg:items-center">
      <SearchInput
        value={search}
        onChange={onSearch}
        label={searchLabel}
        placeholder={`${searchLabel}…`}
        className="lg:max-w-xs lg:flex-1"
      />
      <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
        {extra}
        <SegmentedControl label="Filtrar por estado" value={status} onChange={onStatus} options={STATUS_OPTIONS} />
      </div>
    </div>
  )
}

export function StatTile({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card print:rounded-md print:border-ink-300 print:px-3 print:py-2 print:shadow-none">
      <p className="text-xs font-medium text-ink-500 print:text-[0.6875rem] print:font-semibold print:tracking-wide print:text-ink-600 print:uppercase">
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-bold text-ink-900 tabular-nums print:mt-0 print:text-lg">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-500 print:text-[0.6875rem]">{hint}</p>}
    </div>
  )
}
