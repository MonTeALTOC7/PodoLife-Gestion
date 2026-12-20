import { DatabaseZap, FileSpreadsheet, ShieldCheck } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Card, CardHeader } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import { useImportRuns } from '@/data/queries'
import { formatDateTime } from '@/lib/format'
import type { ImportRun } from '@/types/domain'

const ENTITY_LABEL: Record<string, string> = {
  service_categories: 'Categorías',
  services: 'Servicios',
  service_prices: 'Tarifas',
  items: 'Artículos',
  item_prices: 'Precios',
  staff_members: 'Personal',
  staff_compensation: 'Salarios',
  commission_rules: 'Comisiones',
  review_flags: 'Pendientes',
}

function totals(run: ImportRun) {
  return Object.values(run.summary).reduce(
    (acc, s) => ({
      inserted: acc.inserted + (s.inserted ?? 0),
      updated: acc.updated + (s.updated ?? 0),
      kept: acc.kept + (s.kept_user_edits ?? 0),
    }),
    { inserted: 0, updated: 0, kept: 0 },
  )
}

const columns: Column<ImportRun>[] = [
  { key: 'date', header: 'Fecha', primary: true, cell: (r) => formatDateTime(r.createdAt) },
  { key: 'source', header: 'Fuente', cell: (r) => r.sourceName },
  {
    key: 'entities',
    header: 'Entidades',
    hideOnCard: true,
    cell: (r) =>
      Object.keys(r.summary)
        .map((k) => ENTITY_LABEL[k] ?? k)
        .join(', '),
  },
  { key: 'inserted', header: 'Nuevos', className: 'tabular-nums', cell: (r) => totals(r).inserted },
  { key: 'updated', header: 'Actualizados', className: 'tabular-nums', cell: (r) => totals(r).updated },
  { key: 'kept', header: 'Ediciones conservadas', className: 'tabular-nums', cell: (r) => totals(r).kept },
]

export function ImportSection() {
  const query = useImportRuns()
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          icon={<DatabaseZap className="size-4" />}
          title="Carga inicial de catálogos"
          description="Productos, suministros, servicios, personal, salarios y reglas de comisión desde la fuente aprobada."
        />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
          <Step icon={<FileSpreadsheet className="size-4" />} title="Fuente privada">
            El Excel aprobado se procesa fuera del repositorio y del navegador; nunca se publica.
          </Step>
          <Step icon={<ShieldCheck className="size-4" />} title="Proceso autorizado">
            Se ejecuta con credenciales administrativas del propietario, en una transacción única.
          </Step>
          <Step icon={<DatabaseZap className="size-4" />} title="Sin sobrescribir">
            Repetir la carga no restaura valores antiguos sobre los registros que usted editó.
          </Step>
        </div>
        <div className="px-5 pb-5">
          <Alert tone="info">
            No se cargan citas, pacientes, cobros, ventas, gastos, pagos, saldos de inventario ni planillas históricas.
            Las ambigüedades de la fuente (por ejemplo tarifas variables) quedan marcadas como pendientes de
            confirmación.
          </Alert>
        </div>
      </Card>

      <Card>
        <CardHeader title="Historial de cargas" description="Registro de cada ejecución para trazabilidad." />
        <QueryState query={query}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState
                compact
                icon={<DatabaseZap className="size-5" />}
                title="La carga inicial aún no se ha ejecutado"
                description="Cuando el propietario autorice la carga, cada ejecución aparecerá aquí con su resumen."
              />
            ) : (
              <DataTable rows={rows} columns={columns} getRowKey={(r) => r.id} caption="Historial de cargas" />
            )
          }
        </QueryState>
      </Card>
    </div>
  )
}

function Step({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-ink-50/50 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
        <span aria-hidden className="text-teal-700">
          {icon}
        </span>
        {title}
      </p>
      <p className="mt-1 text-sm text-ink-600">{children}</p>
    </div>
  )
}
