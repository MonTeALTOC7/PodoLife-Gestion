import { CalendarPlus, Pencil, Percent, Plus } from 'lucide-react'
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
import { queryKeys, useCatalogAction, useCommissionRules, useItems, useServices, useStaff } from '@/data/queries'
import { addDays, clinicDateKey, formatDateKey } from '@/lib/format'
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

const DATE = { day: '2-digit', month: 'short', year: 'numeric' } as const

/** Vigente, programada o cerrada respecto de hoy (zona de la clínica). */
function vigencia(r: CommissionRule, today: string): 'programada' | 'cerrada' | 'vigente' {
  if (r.validFrom > today) return 'programada'
  if (r.validTo && r.validTo < today) return 'cerrada'
  return 'vigente'
}

function VigenciaHint({ rule }: { rule: CommissionRule }) {
  const state = vigencia(rule, clinicDateKey())
  if (state === 'vigente') return null
  return <span className="text-xs text-ink-500">{state === 'programada' ? 'Programada' : 'Histórica'}</span>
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
            {r.isActive ? 'Regla inicial' : 'Regla inicial: confirmar base y activar'}
          </span>
        )}
      </span>
    ),
  },
  {
    key: 'target',
    header: 'Aplica a',
    cell: (r) => (
      <span className="flex flex-col">
        <span>
          {r.serviceName
            ? `Servicio: ${r.serviceName}`
            : r.itemName
              ? `Producto: ${r.itemName}`
              : TARGET_LABEL[r.appliesTo]}
        </span>
        <span className="text-xs text-ink-500">{r.staffName ? `Solo ${r.staffName}` : 'Todo el personal'}</span>
      </span>
    ),
  },
  {
    key: 'rate',
    header: 'Porcentaje',
    className: 'text-right tabular-nums',
    cell: (r) => <span className="font-semibold">{percentFromRate(r.rate)} %</span>,
  },
  {
    key: 'from',
    header: 'Vigencia',
    cell: (r) => (
      <span className="flex flex-col">
        <span>
          {r.validTo ? '' : 'Desde '}
          {formatDateKey(r.validFrom, DATE)}
          {r.validTo && ` – ${formatDateKey(r.validTo, DATE)}`}
        </span>
        <VigenciaHint rule={r} />
      </span>
    ),
  },
  { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
]

export function CommissionSection() {
  const query = useCommissionRules()
  const flags = useOpenFlags()
  const formId = useId()
  const [editing, setEditing] = useState<CommissionRule | 'new' | null>(null)
  const [versioning, setVersioning] = useState<CommissionRule | null>(null)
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
          description="Porcentajes por servicios, venta de productos y equipo. Se aplican al cobrar y se pagan en la planilla."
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
                description="Agregue los porcentajes de comisión de servicios y productos que paga la clínica."
              />
            ) : (
              <DataTable
                rows={rules}
                columns={columns}
                getRowKey={(r) => r.id}
                caption="Reglas de comisión"
                actions={(r) => (
                  <>
                    {r.validFrom <= clinicDateKey() && !(r.validTo && r.validTo < clinicDateKey()) && (
                      <IconButton label={`Nueva vigencia de ${r.name}`} size="sm" onClick={() => setVersioning(r)}>
                        <CalendarPlus className="size-4" />
                      </IconButton>
                    )}
                    <IconButton label={`Editar ${r.name}`} size="sm" onClick={() => setEditing(r)}>
                      <Pencil className="size-4" />
                    </IconButton>
                  </>
                )}
              />
            )
          }
        </QueryState>
      </Card>
      <Alert tone="info">
        Los porcentajes son los registrados aquí. Una regla que ya estuvo vigente conserva su porcentaje: para cambiarlo
        registre una nueva vigencia, que cierra la anterior el día previo.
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
      <NewVersionDialog rule={versioning} onClose={() => setVersioning(null)} />
    </div>
  )
}

function NewVersionDialog({ rule, onClose }: { rule: CommissionRule | null; onClose: () => void }) {
  const formId = useId()
  const create = useCatalogAction(
    (g, v: { id: string; validFrom: string; rate: number; notes: string | null }) =>
      g.catalog.newCommissionVersion(v.id, v.validFrom, v.rate, v.notes),
    { success: 'Nueva vigencia registrada', invalidate: [queryKeys.commissionRules] },
  )
  return (
    <Dialog
      open={rule !== null}
      onClose={onClose}
      title={rule ? `Nueva vigencia: ${rule.name}` : 'Nueva vigencia'}
      description="La regla actual se cierra el día anterior al inicio de la nueva; el historial se conserva."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} loading={create.isPending}>
            Registrar vigencia
          </Button>
        </>
      }
    >
      {rule && (
        <NewVersionForm
          key={rule.id}
          rule={rule}
          formId={formId}
          onValid={(v) => create.mutate({ id: rule.id, ...v }, { onSuccess: onClose })}
        />
      )}
    </Dialog>
  )
}

function NewVersionForm({
  rule,
  formId,
  onValid,
}: {
  rule: CommissionRule
  formId: string
  onValid: (v: { validFrom: string; rate: number; notes: string | null }) => void
}) {
  const today = clinicDateKey()
  const min = rule.validFrom >= today ? addDays(rule.validFrom, 1) : today
  const [v, setV] = useState({ ratePercent: percentFromRate(rule.rate), validFrom: min, notes: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const next: Record<string, string> = {}
    const pct = v.ratePercent.trim().replace(',', '.').replace(/\s*%$/, '')
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(pct) || Number(pct) > 100) next.ratePercent = 'Porcentaje entre 0 y 100.'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.validFrom) || v.validFrom < min)
      next.validFrom = `Debe comenzar el ${formatDateKey(min, DATE)} o después.`
    setErrors(next)
    if (Object.keys(next).length) return
    onValid({
      validFrom: v.validFrom,
      rate: Math.round(Number(pct) * 10_000) / 1_000_000,
      notes: v.notes.trim() || null,
    })
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <p className="text-sm text-ink-700 sm:col-span-2">
        Porcentaje actual: <strong>{percentFromRate(rule.rate)} %</strong> desde {formatDateKey(rule.validFrom, DATE)}
        {rule.staffName ? ` · ${rule.staffName}` : ''}.
      </p>
      <InputField
        label="Nuevo porcentaje (%)"
        required
        autoFocus
        inputMode="decimal"
        value={v.ratePercent}
        onChange={(e) => setV({ ...v, ratePercent: e.target.value })}
        error={errors.ratePercent}
      />
      <InputField
        label="Vigente desde"
        type="date"
        required
        min={min}
        value={v.validFrom}
        onChange={(e) => setV({ ...v, validFrom: e.target.value })}
        error={errors.validFrom}
      />
      <TextareaField
        label="Motivo o notas"
        value={v.notes}
        maxLength={500}
        onChange={(e) => setV({ ...v, notes: e.target.value })}
        containerClassName="sm:col-span-2"
      />
    </form>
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
  const items = useItems()
  const staff = useStaff()
  const today = clinicDateKey()
  // Una regla que ya entró en vigencia es historial: solo se editan nombre, notas, estado y cierre.
  const locked = row !== null && row.validFrom < today
  const [v, setV] = useState({
    name: row?.name ?? '',
    appliesTo: (row?.appliesTo ?? 'servicio') as CommissionTarget,
    ratePercent: row ? percentFromRate(row.rate) : '',
    serviceId: row?.serviceId ?? '',
    itemId: row?.itemId ?? '',
    staffId: row?.staffId ?? '',
    validFrom: row?.validFrom ?? clinicDateKey(),
    validTo: row?.validTo ?? '',
    notes: row?.notes ?? '',
    isActive: row?.isActive ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = commissionSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    if (!locked && parsed.data.validFrom < today)
      return setErrors({ validFrom: 'La vigencia debe comenzar hoy o en una fecha futura.' })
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
      {locked && (
        <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600 sm:col-span-2">
          Esta regla ya estuvo vigente: porcentaje, destino, empleado e inicio forman parte del historial. Use «Nueva
          vigencia» para cambiar el porcentaje.
        </p>
      )}
      <SelectField
        label="Aplica a"
        required
        disabled={locked}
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
        disabled={locked}
        value={v.ratePercent}
        onChange={(e) => setV({ ...v, ratePercent: e.target.value })}
        error={errors.ratePercent}
        hint="Ej.: 20 para 20 %."
      />
      <SelectField
        label="Empleado"
        disabled={locked}
        value={v.staffId}
        onChange={(e) => setV({ ...v, staffId: e.target.value })}
        hint="Vacío = regla general para todo el personal."
        containerClassName="sm:col-span-2"
      >
        <option value="">Todo el personal</option>
        {(staff.data ?? [])
          .filter((m) => m.isActive || m.id === v.staffId)
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.fullName}
            </option>
          ))}
      </SelectField>
      {v.appliesTo === 'servicio' && (
        <SelectField
          label="Servicio"
          disabled={locked}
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
      {v.appliesTo === 'producto' && (
        <SelectField
          label="Producto"
          disabled={locked}
          value={v.itemId}
          onChange={(e) => setV({ ...v, itemId: e.target.value })}
          hint="Vacío = todos los productos. Un producto concreto es una excepción a la regla general."
          containerClassName="sm:col-span-2"
        >
          <option value="">Todos los productos</option>
          {(items.data ?? [])
            .filter((i) => i.kind === 'producto' && (i.isActive || i.id === v.itemId))
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
        </SelectField>
      )}
      <InputField
        label="Vigente desde"
        type="date"
        required
        disabled={locked}
        min={locked ? undefined : today}
        value={v.validFrom}
        onChange={(e) => setV({ ...v, validFrom: e.target.value })}
        error={errors.validFrom}
      />
      <InputField
        label="Vigente hasta"
        type="date"
        min={v.validFrom}
        value={v.validTo}
        onChange={(e) => setV({ ...v, validTo: e.target.value })}
        error={errors.validTo}
        hint="Vacío = sin fecha de cierre."
      />
      <div className="flex items-end sm:col-span-2">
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
          <Badge tone="teal">Regla inicial</Badge> Sus cambios se conservan aunque se repita la carga de datos
          iniciales.
        </p>
      )}
    </form>
  )
}
