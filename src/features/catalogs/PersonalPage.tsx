import { useAuth } from '@/auth/AuthContext'
import { CalendarClock, Pencil, Percent, Plus, UserRoundCog, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { useStaff } from '@/data/queries'
import { normalizeSearch } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { StaffMember } from '@/types/domain'
import { ActiveBadge } from './StatusBadge'
import { StaffEditor } from './editors'
import { ScheduleDialog } from './ScheduleDialog'
import { FlagBadge } from './review'
import { useOpenFlags } from './review-flags'
import { useEditTarget } from './useEditTarget'
import { CatalogToolbar, StatTile } from './CatalogToolbar'
import { matchesStatus, type StatusFilter } from './status'

const columnsFor = (flags: ReturnType<typeof useOpenFlags>): Column<StaffMember>[] => [
  {
    key: 'name',
    header: 'Nombre',
    primary: true,
    cell: (r) => (
      <span className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-100 text-xs font-semibold text-ink-700"
        >
          {initials(r.fullName)}
        </span>
        <span className="font-medium text-ink-900">{r.fullName}</span>
      </span>
    ),
  },
  { key: 'role', header: 'Cargo', cell: (r) => r.roleTitle ?? <span className="text-ink-500">Sin cargo</span> },
  {
    key: 'tech',
    header: 'Atención',
    cell: (r) => (
      <span className="flex flex-wrap items-center gap-1.5">
        {r.isTechnician ? <Badge tone="teal">Técnico</Badge> : <span className="text-ink-500">No atiende</span>}
        {flags.find(r.sourceKey, 'is_technician') && <FlagBadge flag={flags.find(r.sourceKey, 'is_technician')} />}
      </span>
    ),
  },
  {
    key: 'salary',
    header: 'Base salarial',
    cell: (r) =>
      r.hasBaseSalary ? (
        <Badge tone="success">Registrada</Badge>
      ) : (
        <FlagBadge flag={flags.find(r.sourceKey, 'monthly_base_salary')} fallback="Por validar" />
      ),
  },
  { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
]

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

export function PersonalPage() {
  const module = getModule('personal')
  const query = useStaff()
  const canEdit = useAuth().can('payroll.write')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('activos')
  const flags = useOpenFlags()
  const editor = useEditTarget(query.data)
  const [scheduleFor, setScheduleFor] = useState<StaffMember | null>(null)

  const rows = useMemo(() => {
    const q = normalizeSearch(search)
    return (query.data ?? []).filter(
      (s) =>
        matchesStatus(s.isActive, status) && (!q || normalizeSearch(`${s.fullName} ${s.roleTitle ?? ''}`).includes(q)),
    )
  }, [query.data, search, status])

  const active = query.data?.filter((s) => s.isActive) ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={module.label}
        actions={
          <>
            {canEdit && (
              <Link
                to="/configuracion/comisiones"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink-800 shadow-card hover:bg-ink-50"
              >
                <Percent className="size-4" aria-hidden /> Comisiones
              </Link>
            )}
            <Link
              to="/planilla"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink-800 shadow-card hover:bg-ink-50"
            >
              <Wallet className="size-4" aria-hidden /> Planilla
            </Link>
            {canEdit && (
              <Button icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
                Agregar persona
              </Button>
            )}
          </>
        }
      />
      <Alert tone="info" title="Datos sensibles">
        Los montos salariales no se muestran en listados: el salario, su divisor diario, sus vigencias y las comisiones
        de cada persona se consultan en su ficha (lápiz). Las jornadas, descansos y ausencias de cada técnico definen la
        disponibilidad real de la agenda.
      </Alert>

      {query.data && query.data.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatTile label="Personal activo" value={active.length} />
          <StatTile label="Técnicos activos" value={active.filter((s) => s.isTechnician).length} />
          <StatTile label="Base salarial por validar" value={active.filter((s) => !s.hasBaseSalary).length} />
        </div>
      )}

      <Card>
        <QueryState query={query}>
          {(data) =>
            data.length === 0 ? (
              <EmptyState
                icon={<UserRoundCog className="size-6" />}
                title="Aún no hay personal registrado"
                description="Agregue a cada persona con su cargo y salario. Marque como técnicos a quienes atienden citas."
                actions={
                  canEdit && (
                    <Button icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
                      Agregar persona
                    </Button>
                  )
                }
              />
            ) : (
              <>
                <CatalogToolbar
                  search={search}
                  onSearch={setSearch}
                  searchLabel="Buscar persona"
                  status={status}
                  onStatus={setStatus}
                />
                {rows.length === 0 ? (
                  <EmptyState compact title="Sin coincidencias" description="Ajuste la búsqueda o los filtros." />
                ) : (
                  <DataTable
                    rows={rows}
                    columns={columnsFor(flags)}
                    getRowKey={(r) => r.id}
                    caption="Personal"
                    actions={
                      canEdit
                        ? (r) => (
                            <>
                              {r.isTechnician && (
                                <IconButton
                                  label={`Horario y ausencias de ${r.fullName}`}
                                  size="sm"
                                  onClick={() => setScheduleFor(r)}
                                >
                                  <CalendarClock className="size-4" />
                                </IconButton>
                              )}
                              <IconButton label={`Editar ${r.fullName}`} size="sm" onClick={() => editor.open(r)}>
                                <Pencil className="size-4" />
                              </IconButton>
                            </>
                          )
                        : undefined
                    }
                  />
                )}
              </>
            )
          }
        </QueryState>
      </Card>
      <StaffEditor target={canEdit ? editor.target : null} onClose={editor.close} />
      <ScheduleDialog member={scheduleFor} onClose={() => setScheduleFor(null)} />
    </div>
  )
}
