import { CalendarClock, Pencil, Plus, UserRoundCog } from 'lucide-react'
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
import { PhaseBadge } from '../PhaseBadge'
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
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description={module.summary}
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => editor.open('new')}>
            Agregar persona
          </Button>
        }
      />
      <Alert tone="info" title="Datos sensibles">
        Los montos salariales no se muestran en listados: se consultan y editan en la ficha de cada persona. Las
        jornadas, descansos y ausencias de cada técnico definen la disponibilidad real de la agenda. Contratos y
        asistencia todavía no se registran en la aplicación.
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
                description="El personal, sus salarios y las reglas de comisión se crearán con la carga inicial desde la fuente aprobada."
                actions={
                  <Link
                    to="/configuracion/carga-inicial"
                    className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline"
                  >
                    Ver estado de la carga inicial
                  </Link>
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
                    actions={(r) => (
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
                    )}
                  />
                )}
              </>
            )
          }
        </QueryState>
      </Card>
      <StaffEditor target={editor.target} onClose={editor.close} />
      <ScheduleDialog member={scheduleFor} onClose={() => setScheduleFor(null)} />
    </div>
  )
}
