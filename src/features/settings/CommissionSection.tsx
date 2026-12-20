import { Pencil, Percent, Plus } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { InputField, SelectField, Switch, TextareaField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { queryKeys, useCatalogAction, useCommissionRules, useServices } from '@/data/queries'
import { clinicDateKey, formatDateKey } from '@/lib/format'
import type { CommissionRule, CommissionRuleInput, CommissionTarget } from '@/types/domain'
import { ActiveBadge } from '../catalogs/StatusBadge'
import { FlagHint } from '../catalogs/review'
import { useOpenFlags } from '../catalogs/review-flags'
import { commissionSchema, percentFromRate } from '../catalogs/schemas'
import { fieldErrors } from './schemas'

const TARGET_LABEL: Record<CommissionTarget, string> = {
  servicio: 'Servicios',
  producto: 'Venta de productos',
  equipo: 'Equipo',
}

const columns: Column<CommissionRule>[] = [
  {
    key: 'name',
    header: 'Regla',
    primary: true,
    cell: (r) => (
      <span className="flex flex-col">
        <span className="font-medium text-ink-900">{r.name}</span>
        {r.fromInitialLoad && (
          <span className="text-xs text-ink-500" title={r.notes ?? undefined}>
            {r.isActive ? 'Verificada en la fuente' : 'Propuesta de la fuente: confirmar base y activar'}
          </span>
        )}
      </span>
    ),
  },
  {
    key: 'target',
    header: 'Aplica a',
    cell: (r) => (r.serviceName ? `Servicio: ${r.serviceName}` : TARGET_LABEL[r.appliesTo]),
  },
  {
    key: 'rate',
    header: 'Porcentaje',
    className: 'text-right tabular-nums',
    cell: (r) => <span className="font-semibold">{percentFromRate(r.rate)} %</span>,
  },
  {
    key: 'from',
    header: 'Vigente desde',
    cell: (r) => formatDateKey(r.validFrom, { day: '2-digit', month: 'short', year: 'numeric' }),
  },
  { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
]

export function CommissionSection() {
  const query = useCommissionRules()
  const flags = useOpenFlags()
  const formId = useId()
  const [editing, setEditing] = useState<CommissionRule | 'new' | null>(null)
  const save = useCatalogAction(
    (g, v: { id: string | null; input: CommissionRuleInput }) => g.catalog.saveCommissionRule(v.id, v.input),
    { success: 'Regla de comisión guardada', invalidate: [queryKeys.commissionRules, queryKeys.reviewFlags] },
  )
  const pending = flags.open.filter((f) => f.entity === 'commission')
  const row = editing === 'new' ? null : editing
  const close = () => setEditing(null)

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          icon={<Percent className="size-4" />}
          title="Reglas de comisión"
          description="Porcentajes por servicios, venta de productos y equipo. Se aplicarán en ventas y planilla (fases 3 y 5)."
          actions={
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Agregar
            </Button>
          }
        />
        {pending.length > 0 && (
          <div className="flex flex-col gap-2 px-5 pt-4" data-testid="commission-pending">
            {pending.map((f) => (
              <FlagHint key={f.id} flag={f} />
            ))}
          </div>
        )}
        <QueryState query={query}>
          {(rules) =>
            rules.length === 0 ? (
              <EmptyState
                compact
                icon={<Percent className="size-5" />}
                title="Aún no hay reglas de comisión"
                description="La carga inicial crea solo las reglas verificables en la fuente; las demás se definen aquí."
              />
            ) : (
              <DataTable
                rows={rules}
                columns={columns}
                getRowKey={(r) => r.id}
                caption="Reglas de comisión"
                actions={(r) => (
                  <IconButton label={`Editar ${r.name}`} size="sm" onClick={() => setEditing(r)}>
                    <Pencil className="size-4" />
                  </IconButton>
                )}
              />
            )
          }
        </QueryState>
      </Card>
      <Alert tone="info">
        Los porcentajes no están fijados en el código: provienen de la fuente verificada o de lo que se registre aquí.
        Las normas laborales y fiscales se validan antes de automatizar la planilla.
      </Alert>

      <Dialog
        open={editing !== null}
        onClose={close}
        title={row ? `Editar ${row.name}` : 'Agregar regla de comisión'}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" form={formId} loading={save.isPending}>
              Guardar
            </Button>
          </>
        }
      >
        {editing !== null && (
          <CommissionForm
            key={row?.id ?? 'new'}
            row={row}
            formId={formId}
            onValid={(input) => save.mutate({ id: row?.id ?? null, input }, { onSuccess: close })}
          />
        )}
      </Dialog>
    </div>
  )
}

function CommissionForm({
  row,
  formId,
  onValid,
}: {
  row: CommissionRule | null
  formId: string
  onValid: (input: CommissionRuleInput) => void
}) {
  const services = useServices()
  const [v, setV] = useState({
    name: row?.name ?? '',
    appliesTo: (row?.appliesTo ?? 'servicio') as CommissionTarget,
    ratePercent: row ? percentFromRate(row.rate) : '',
    serviceId: row?.serviceId ?? '',
    validFrom: row?.validFrom ?? clinicDateKey(),
    notes: row?.notes ?? '',
    isActive: row?.isActive ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = commissionSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    onValid(parsed.data)
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <InputField
        label="Nombre"
        required
        autoFocus
        value={v.name}
        onChange={(e) => setV({ ...v, name: e.target.value })}
        error={errors.name}
        containerClassName="sm:col-span-2"
      />
      <SelectField
        label="Aplica a"
        required
        value={v.appliesTo}
        onChange={(e) => setV({ ...v, appliesTo: e.target.value as CommissionTarget })}
      >
        {Object.entries(TARGET_LABEL).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <InputField
        label="Porcentaje (%)"
        required
        inputMode="decimal"
        value={v.ratePercent}
        onChange={(e) => setV({ ...v, ratePercent: e.target.value })}
        error={errors.ratePercent}
        hint="Ej.: 20 para 20 %."
      />
      {v.appliesTo === 'servicio' && (
        <SelectField
          label="Servicio"
          value={v.serviceId}
          onChange={(e) => setV({ ...v, serviceId: e.target.value })}
          hint="Vacío = todos los servicios."
          containerClassName="sm:col-span-2"
        >
          <option value="">Todos los servicios</option>
          {(services.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
      )}
      <InputField
        label="Vigente desde"
        type="date"
        required
        value={v.validFrom}
        onChange={(e) => setV({ ...v, validFrom: e.target.value })}
        error={errors.validFrom}
      />
      <div className="flex items-end">
        <Switch label="Activa" checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
      </div>
      <TextareaField
        label="Notas"
        value={v.notes}
        onChange={(e) => setV({ ...v, notes: e.target.value })}
        error={errors.notes}
        containerClassName="sm:col-span-2"
      />
      {row?.fromInitialLoad && (
        <p className="text-xs text-ink-500 sm:col-span-2">
          <Badge tone="teal">Carga inicial</Badge> Al guardar cambios, la carga inicial ya no sobrescribirá esta regla.
        </p>
      )}
    </form>
  )
}
