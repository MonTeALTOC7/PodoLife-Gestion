import { CreditCard, MapPin, Warehouse as WarehouseIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import type { Column } from '@/components/ui/DataTable'
import { InputField, SelectField, Switch } from '@/components/ui/Field'
import { queryKeys, useBranches, useCrudMutations, usePaymentMethods, useWarehouses } from '@/data/queries'
import type { Branch, BranchInput, PaymentMethod, PaymentMethodInput, Warehouse, WarehouseInput } from '@/types/domain'
import { ActiveBadge } from '../catalogs/StatusBadge'
import { CrudSection, type FormRenderProps } from './CrudSection'
import { branchSchema, fieldErrors, paymentMethodSchema, warehouseSchema } from './schemas'

const codeCell = (code: string) => <code className="rounded bg-ink-100 px-1.5 py-0.5 text-xs text-ink-700">{code}</code>

// ---------------------------------------------------------------- Sucursales
export function BranchesSection() {
  const query = useBranches()
  const mutations = useCrudMutations<Branch, BranchInput>(queryKeys.branches, (g) => g.branches, {
    singular: 'sucursal',
    femenine: true,
  })
  const columns: Column<Branch>[] = [
    { key: 'name', header: 'Sucursal', primary: true, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'code', header: 'Código', cell: (r) => codeCell(r.code) },
    { key: 'address', header: 'Dirección', cell: (r) => r.address ?? <span className="text-ink-500">—</span> },
    { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ]
  return (
    <CrudSection
      title="Sucursales"
      description="Ubicaciones donde opera la clínica."
      icon={<MapPin className="size-4" />}
      noun={{ singular: 'sucursal', article: 'la' }}
      query={query}
      columns={columns}
      mutations={mutations}
      emptyTitle="Aún no hay sucursales"
      emptyDescription="Agregue la sucursal principal para configurar almacenes y caja."
      renderForm={(p) => <BranchForm {...p} />}
    />
  )
}

function BranchForm({ initial, formId, onValid }: FormRenderProps<Branch, BranchInput>) {
  const [v, setV] = useState({
    code: initial?.code ?? '',
    name: initial?.name ?? '',
    address: initial?.address ?? '',
    phone: initial?.phone ?? '',
    isActive: initial?.isActive ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = branchSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    onValid(parsed.data)
  }
  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <InputField
        label="Nombre"
        required
        value={v.name}
        onChange={(e) => setV({ ...v, name: e.target.value })}
        error={errors.name}
        autoFocus
      />
      <InputField
        label="Código"
        required
        value={v.code}
        onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })}
        error={errors.code}
        hint="Ej.: CENTRAL"
      />
      <InputField
        label="Dirección"
        value={v.address}
        onChange={(e) => setV({ ...v, address: e.target.value })}
        error={errors.address}
        containerClassName="sm:col-span-2"
      />
      <InputField
        label="Teléfono"
        type="tel"
        value={v.phone}
        onChange={(e) => setV({ ...v, phone: e.target.value })}
        error={errors.phone}
      />
      <div className="sm:col-span-2">
        <Switch
          checked={v.isActive}
          onChange={(isActive) => setV({ ...v, isActive })}
          label="Activa"
          description="Las sucursales inactivas no se ofrecen en nuevas operaciones."
        />
      </div>
    </form>
  )
}

// ---------------------------------------------------------------- Almacenes
const PURPOSE_LABEL: Record<Warehouse['purpose'], string> = {
  venta: 'Venta de productos',
  clinico: 'Uso clínico',
  general: 'General',
}

export function WarehousesSection() {
  const query = useWarehouses()
  const branches = useBranches()
  const mutations = useCrudMutations<Warehouse, WarehouseInput>(queryKeys.warehouses, (g) => g.warehouses, {
    singular: 'almacén',
  })
  const branchName = (id: string) => branches.data?.find((b) => b.id === id)?.name ?? '—'
  const activeBranches = branches.data?.filter((b) => b.isActive) ?? []
  const columns: Column<Warehouse>[] = [
    { key: 'name', header: 'Almacén', primary: true, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'code', header: 'Código', cell: (r) => codeCell(r.code) },
    {
      key: 'purpose',
      header: 'Uso',
      cell: (r) => <Badge tone={r.purpose === 'clinico' ? 'teal' : 'neutral'}>{PURPOSE_LABEL[r.purpose]}</Badge>,
    },
    { key: 'branch', header: 'Sucursal', cell: (r) => branchName(r.branchId) },
    { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ]
  return (
    <CrudSection
      title="Almacenes"
      description="Dónde se guardan los productos y suministros. La clínica trabaja con su almacén central."
      icon={<WarehouseIcon className="size-4" />}
      noun={{ singular: 'almacén', article: 'el' }}
      query={query}
      columns={columns}
      mutations={mutations}
      emptyTitle="Aún no hay almacenes"
      emptyDescription="Cree el almacén central para registrar compras, existencias y ventas de productos."
      blocked={
        branches.data && activeBranches.length === 0 ? (
          <Alert tone="warning" title="Primero registre una sucursal activa">
            Cada almacén pertenece a una sucursal.{' '}
            <Link to="/configuracion/sucursales" className="font-medium text-teal-700 underline">
              Ir a Sucursales
            </Link>
          </Alert>
        ) : undefined
      }
      renderForm={(p) => <WarehouseForm {...p} branches={branches.data ?? []} />}
    />
  )
}

function WarehouseForm({
  initial,
  formId,
  onValid,
  branches,
}: FormRenderProps<Warehouse, WarehouseInput> & { branches: Branch[] }) {
  const options = branches.filter((b) => b.isActive || b.id === initial?.branchId)
  const [v, setV] = useState({
    branchId: initial?.branchId ?? options[0]?.id ?? '',
    code: initial?.code ?? '',
    name: initial?.name ?? '',
    purpose: initial?.purpose ?? ('general' as Warehouse['purpose']),
    isActive: initial?.isActive ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = warehouseSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    onValid(parsed.data)
  }
  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <InputField
        label="Nombre"
        required
        value={v.name}
        onChange={(e) => setV({ ...v, name: e.target.value })}
        error={errors.name}
        autoFocus
      />
      <InputField
        label="Código"
        required
        value={v.code}
        onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })}
        error={errors.code}
        hint="Ej.: VITRINA"
      />
      {options.length > 1 && (
        <SelectField
          label="Sucursal"
          required
          value={v.branchId}
          onChange={(e) => setV({ ...v, branchId: e.target.value })}
          error={errors.branchId}
        >
          {options.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
      )}
      <SelectField
        label="Uso"
        value={v.purpose}
        onChange={(e) => setV({ ...v, purpose: e.target.value as Warehouse['purpose'] })}
      >
        <option value="venta">{PURPOSE_LABEL.venta}</option>
        <option value="clinico">{PURPOSE_LABEL.clinico}</option>
        <option value="general">{PURPOSE_LABEL.general}</option>
      </SelectField>
      <div className="sm:col-span-2">
        <Switch checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} label="Activo" />
      </div>
    </form>
  )
}

// ---------------------------------------------------------------- Medios de pago
const KIND_LABEL: Record<PaymentMethod['kind'], string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  billetera: 'Billetera electrónica',
  otro: 'Otro',
}

export function PaymentMethodsSection() {
  const query = usePaymentMethods()
  const mutations = useCrudMutations<PaymentMethod, PaymentMethodInput>(
    queryKeys.paymentMethods,
    (g) => g.paymentMethods,
    { singular: 'medio de pago' },
  )
  const columns: Column<PaymentMethod>[] = [
    { key: 'name', header: 'Medio de pago', primary: true, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'code', header: 'Código', cell: (r) => codeCell(r.code) },
    { key: 'kind', header: 'Tipo', cell: (r) => KIND_LABEL[r.kind] },
    { key: 'ref', header: 'Referencia', cell: (r) => (r.requiresReference ? 'Obligatoria' : 'No') },
    { key: 'order', header: 'Orden', className: 'tabular-nums', cell: (r) => r.sortOrder },
    { key: 'status', header: 'Estado', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ]
  return (
    <CrudSection
      title="Medios de pago"
      description="Formas de cobro y pago aceptadas en caja."
      icon={<CreditCard className="size-4" />}
      noun={{ singular: 'medio de pago', article: 'el' }}
      query={query}
      columns={columns}
      mutations={mutations}
      emptyTitle="Aún no hay medios de pago"
      emptyDescription="Defina los medios que la clínica acepta (por ejemplo efectivo o tarjeta). No se crean automáticamente."
      renderForm={(p) => <PaymentMethodForm {...p} />}
    />
  )
}

function PaymentMethodForm({ initial, formId, onValid }: FormRenderProps<PaymentMethod, PaymentMethodInput>) {
  const [v, setV] = useState({
    code: initial?.code ?? '',
    name: initial?.name ?? '',
    kind: initial?.kind ?? ('efectivo' as PaymentMethod['kind']),
    requiresReference: initial?.requiresReference ?? false,
    sortOrder: String(initial?.sortOrder ?? 0),
    isActive: initial?.isActive ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = paymentMethodSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    onValid(parsed.data)
  }
  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <InputField
        label="Nombre"
        required
        value={v.name}
        onChange={(e) => setV({ ...v, name: e.target.value })}
        error={errors.name}
        autoFocus
      />
      <InputField
        label="Código"
        required
        value={v.code}
        onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })}
        error={errors.code}
        hint="Ej.: EFECTIVO"
      />
      <SelectField
        label="Tipo"
        value={v.kind}
        onChange={(e) => setV({ ...v, kind: e.target.value as PaymentMethod['kind'] })}
      >
        {Object.entries(KIND_LABEL).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <InputField
        label="Orden"
        type="number"
        inputMode="numeric"
        min={0}
        value={v.sortOrder}
        onChange={(e) => setV({ ...v, sortOrder: e.target.value })}
        error={errors.sortOrder}
      />
      <div className="grid gap-3 sm:col-span-2">
        <Switch
          checked={v.requiresReference}
          onChange={(requiresReference) => setV({ ...v, requiresReference })}
          label="Exigir referencia"
          description="Por ejemplo, número de voucher o de transferencia."
        />
        <Switch checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} label="Activo" />
      </div>
    </form>
  )
}
