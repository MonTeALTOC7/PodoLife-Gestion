import { CalendarPlus, Pencil, UserPlus, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { usePatients } from '@/data/queries'
import { formatDateKey } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { Patient } from '@/types/domain'
import { CatalogToolbar, StatTile } from '../catalogs/CatalogToolbar'
import { ActiveBadge } from '../catalogs/StatusBadge'
import { matchesStatus, type StatusFilter } from '../catalogs/status'
import { PhaseBadge } from '../PhaseBadge'
import { PatientEditor } from './PatientEditor'
import { patientMatches } from './search'

const PAGE = 50

const columns: Column<Patient>[] = [
  {
    key: 'name',
    header: 'Paciente',
    primary: true,
    cell: (p) => (
      <Link to={`/pacientes/${p.id}`} className="flex flex-col hover:underline">
        <span className="font-medium text-ink-900">{p.fullName}</span>
        <span className="text-xs text-ink-500 tabular-nums">{p.code}</span>
      </Link>
    ),
  },
  {
    key: 'phone',
    header: 'Teléfono',
    cell: (p) =>
      p.phone ? (
        <span className="tabular-nums">{p.phone}</span>
      ) : (
        <span className="text-ink-500">Sin teléfono</span>
      ),
  },
  {
    key: 'whatsapp',
    header: 'WhatsApp',
    cell: (p) => (p.whatsappConsent ? <Badge tone="teal">Acepta</Badge> : <span className="text-ink-500">No</span>),
  },
  {
    key: 'since',
    header: 'Registro',
    cell: (p) => formatDateKey(p.createdAt.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }),
  },
  { key: 'status', header: 'Estado', cell: (p) => <ActiveBadge active={p.isActive} /> },
]

export function PacientesPage() {
  const module = getModule('pacientes')
  const query = usePatients()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('q') ?? '')
  const [status, setStatus] = useState<StatusFilter>('activos')
  const [limit, setLimit] = useState(PAGE)
  const [editing, setEditing] = useState<Patient | 'new' | null>(params.get('nuevo') ? 'new' : null)

  const filtered = useMemo(
    () => (query.data ?? []).filter((p) => matchesStatus(p.isActive, status) && patientMatches(p, search)),
    [query.data, search, status],
  )
  const visible = filtered.slice(0, limit)

  const closeEditor = () => {
    setEditing(null)
    if (params.get('nuevo')) {
      const next = new URLSearchParams(params)
      next.delete('nuevo')
      setParams(next, { replace: true })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={<PhaseBadge module={module} />}
        title={module.label}
        description={module.summary}
        actions={
          <Button icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>
            Registrar paciente
          </Button>
        }
      />

      {query.data && query.data.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Pacientes activos" value={query.data.filter((p) => p.isActive).length} />
          <StatTile label="Aceptan WhatsApp" value={query.data.filter((p) => p.isActive && p.whatsappConsent).length} />
          <StatTile label="Sin teléfono" value={query.data.filter((p) => p.isActive && !p.phone).length} />
          <StatTile label="Inactivos" value={query.data.filter((p) => !p.isActive).length} />
        </div>
      )}

      <Card>
        <QueryState query={query}>
          {(data) =>
            data.length === 0 ? (
              <EmptyState
                icon={<Users className="size-6" />}
                title="Aún no hay pacientes registrados"
                description="Registre pacientes aquí o al agendar una cita. No se importan pacientes históricos."
                actions={
                  <Button icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>
                    Registrar paciente
                  </Button>
                }
              />
            ) : (
              <>
                <CatalogToolbar
                  search={search}
                  onSearch={(v) => {
                    setSearch(v)
                    setLimit(PAGE)
                  }}
                  searchLabel="Buscar por nombre, teléfono o código"
                  status={status}
                  onStatus={setStatus}
                />
                {filtered.length === 0 ? (
                  <EmptyState
                    compact
                    title="Sin coincidencias"
                    description="Ajuste la búsqueda o registre al paciente."
                    actions={
                      <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>
                        Registrar «{search.trim() || 'nuevo'}»
                      </Button>
                    }
                  />
                ) : (
                  <DataTable
                    rows={visible}
                    columns={columns}
                    getRowKey={(p) => p.id}
                    caption="Pacientes"
                    actions={(p) => (
                      <div className="flex justify-end gap-1">
                        {p.isActive && (
                          <Link
                            to={`/agenda?nuevo=cita&paciente=${p.id}`}
                            aria-label={`Agendar cita para ${p.fullName}`}
                            title="Agendar cita"
                            className="grid size-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-100"
                          >
                            <CalendarPlus className="size-4" />
                          </Link>
                        )}
                        <IconButton label={`Editar ${p.fullName}`} size="sm" onClick={() => setEditing(p)}>
                          <Pencil className="size-4" />
                        </IconButton>
                      </div>
                    )}
                  />
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-xs text-ink-500">
                  <p>
                    <Badge tone="neutral">{visible.length}</Badge> de {filtered.length} pacientes
                  </p>
                  {filtered.length > visible.length && (
                    <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>
                      Mostrar más
                    </Button>
                  )}
                </div>
              </>
            )
          }
        </QueryState>
      </Card>
      <PatientEditor
        open={editing !== null}
        patient={editing === 'new' ? null : editing}
        initialName={editing === 'new' && search.trim() && !/\d/.test(search) ? search.trim() : undefined}
        onClose={closeEditor}
      />
    </div>
  )
}
