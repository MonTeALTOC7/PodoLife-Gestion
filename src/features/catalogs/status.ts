export type StatusFilter = 'activos' | 'inactivos' | 'todos'

export const STATUS_OPTIONS = [
  { value: 'activos', label: 'Activos' },
  { value: 'inactivos', label: 'Inactivos' },
  { value: 'todos', label: 'Todos' },
] as const

export function matchesStatus(active: boolean, filter: StatusFilter): boolean {
  return filter === 'todos' || (filter === 'activos' ? active : !active)
}
