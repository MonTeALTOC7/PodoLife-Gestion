import { useAuth } from '@/auth/AuthContext'
import { CalendarPlus, Pencil, UserPlus, Users } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { usePatientCounts, usePatientSearch } from '@/data/queries'
import { formatDateKey } from '@/lib/format'
import { getModule } from '@/navigation/modules'
import type { Patient } from '@/types/domain'
import { CatalogToolbar, StatTile } from '../catalogs/CatalogToolbar'
import { ActiveBadge } from '../catalogs/StatusBadge'
import type { StatusFilter } from '../catalogs/status'
import { PatientEditor } from './PatientEditor'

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
      p.phone ? <span className="tabular-nums">{p.phone}</span> : <span className="text-ink-500">Sin teléfono</span>,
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
  const { can } = useAuth()
  const canEdit = can('patients.write')
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('q') ?? '')
  const [status, setStatus] = useState<StatusFilter>('activos')
  const [limit, setLimit] = useState(PAGE)
  const [editing, setEditing] = useState<Patient | 'new' | null>(canEdit && params.get('nuevo') ? 'new' : null)
  // Búsqueda, página y conteos se resuelven en el servidor: sin el corte de 1000 filas de la API.
  const text = useDeferredValue(search)
  const query = usePatientSearch({ text, status, offset: 0, limit })
  const counts = usePatientCounts()
  const total = counts.data ? counts.data.active + counts.data.inactive : null
  const visible = query.data?.rows ?? []
  const matches = query.data?.total ?? 0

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
        title={module.label}
        actions={
          canEdit && (
            <Button icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>
              Registrar paciente
            </Button>
          )
        }
      />

      {counts.data && total !== null && total > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Pacientes activos" value={counts.data.active} />
          <StatTile label="Aceptan WhatsApp" value={counts.data.whatsapp} />
          <StatTile label="Sin teléfono" value={counts.data.noPhone} />
          <StatTile label="Inactivos" value={counts.data.inactive} />
        </div>
      )}

      <Card>
        <QueryState query={query}>
          {() =>
            total === 0 ? (
              <EmptyState
                icon={<Users className="size-6" />}
                title="Aún no hay pacientes registrados"
                description={
                  canEdit
                    ? 'Registre al paciente aquí o directamente al agendar su primera cita.'
                    : 'Aquí aparecerán los pacientes de sus citas.'
                }
                actions={
                  canEdit && (
                    <Button icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>
                      Registrar paciente
                    </Button>
                  )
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
                {matches === 0 ? (
                  <EmptyState
                    compact
                    title="Sin coincidencias"
                    description="Ajuste la búsqueda o registre al paciente."
                    actions={
                      canEdit && (
                        <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>
                          Registrar «{search.trim() || 'nuevo'}»
                        </Button>
                      )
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
                        {p.isActive && can('agenda.write') && (
                          <Link
                            to={`/agenda?nuevo=cita&paciente=${p.id}`}
                            aria-label={`Agendar cita para ${p.fullName}`}
                            title="Agendar cita"
                            className="grid size-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-100"
                          >
                            <CalendarPlus className="size-4" />
                          </Link>
                        )}
                        {canEdit && (
                          <IconButton label={`Editar ${p.fullName}`} size="sm" onClick={() => setEditing(p)}>
                            <Pencil className="size-4" />
                          </IconButton>
                        )}
                      </div>
                    )}
                  />
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-xs text-ink-500">
                  <p>
                    <Badge tone="neutral">{visible.length}</Badge> de {matches} pacientes
                  </p>
                  {matches > visible.length && (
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
