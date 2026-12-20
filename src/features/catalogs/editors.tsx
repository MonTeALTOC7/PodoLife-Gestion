/**
 * Edición de catálogos precargados: datos, precio/tarifa vigente y base salarial.
 * Los campos que la fuente no trae (o trae contradictorios) se muestran señalados y editables.
 * Un precio, tarifa o salario nuevo se guarda como versión vigente desde hoy: no se borra el historial.
 */
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField, Switch } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { queryKeys, useCatalogAction, useCompensation, useUnits } from '@/data/queries'
import { formatCurrency } from '@/lib/format'
import type { ItemKind, ItemRow, ServiceRow, StaffMember } from '@/types/domain'
import { fieldErrors } from '../settings/schemas'
import { FlagHint } from './review'
import { useOpenFlags } from './review-flags'
import { itemSchema, serviceSchema, staffSchema } from './schemas'

type Target<T> = T | 'new' | null

function EditorDialog({
  open,
  title,
  description,
  onClose,
  formId,
  saving,
  children,
}: {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  formId: string
  saving: boolean
  children: ReactNode
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  )
}

const moneyText = (value: string | null) => (value === null ? '' : String(Number(value)))
const sameMoney = (a: number | null, b: string | null) => a !== null && b !== null && a === Number(b)

// ─────────────────────────────────────────────────────────────── Artículos
export function ItemEditor({
  target,
  kind,
  onClose,
}: {
  target: Target<ItemRow>
  kind: ItemKind
  onClose: () => void
}) {
  const formId = useId()
  const save = useCatalogAction(
    async (g, v: { id: string | null; input: Parameters<typeof g.catalog.saveItem>[1]; price: number | null }) => {
      const id = await g.catalog.saveItem(v.id, v.input)
      if (v.price !== null) await g.catalog.setItemPrice(id, v.price)
    },
    { success: 'Artículo guardado', invalidate: [queryKeys.items, queryKeys.reviewFlags] },
  )
  const row = target === 'new' ? null : target
  const effectiveKind = row?.kind ?? kind
  return (
    <EditorDialog
      open={target !== null}
      onClose={onClose}
      formId={formId}
      saving={save.isPending}
      title={row ? `Editar ${row.name}` : effectiveKind === 'producto' ? 'Agregar producto' : 'Agregar suministro'}
      description={
        effectiveKind === 'producto'
          ? 'Producto comercial: se vende en caja.'
          : 'Suministro clínico: se consume en la atención; no tiene precio de venta.'
      }
    >
      {target !== null && (
        <ItemForm
          key={row?.id ?? 'new'}
          row={row}
          kind={effectiveKind}
          formId={formId}
          onValid={(input, price) => save.mutate({ id: row?.id ?? null, input, price }, { onSuccess: onClose })}
        />
      )}
    </EditorDialog>
  )
}

function ItemForm({
  row,
  kind,
  formId,
  onValid,
}: {
  row: ItemRow | null
  kind: ItemKind
  formId: string
  onValid: (
    input: {
      name: string
      sku: string | null
      kind: ItemKind
      unitCode: string
      minStock: number | null
      isActive: boolean
    },
    price: number | null,
  ) => void
}) {
  const units = useUnits()
  const flags = useOpenFlags()
  const priceFlag = flags.find(row?.sourceKey ?? null, 'sale_price')
  const [v, setV] = useState({
    name: row?.name ?? '',
    sku: row?.sku ?? '',
    kind,
    unitCode: row?.unitCode ?? 'unidad',
    minStock: row?.minStock ? String(Number(row.minStock)) : '',
    isActive: row?.isActive ?? true,
    salePrice: moneyText(row?.currentPrice ?? null),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = itemSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    const { salePrice, ...input } = parsed.data
    const price = kind === 'producto' && !sameMoney(salePrice, row?.currentPrice ?? null) ? salePrice : null
    onValid(input, price)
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
      <InputField
        label="SKU / código"
        value={v.sku}
        onChange={(e) => setV({ ...v, sku: e.target.value.toUpperCase() })}
        error={errors.sku}
        hint="Opcional."
      />
      <SelectField
        label="Unidad"
        required
        value={v.unitCode}
        onChange={(e) => setV({ ...v, unitCode: e.target.value })}
        error={errors.unitCode}
      >
        {(units.data ?? [{ code: v.unitCode, name: v.unitCode }]).map((u) => (
          <option key={u.code} value={u.code}>
            {u.name}
          </option>
        ))}
      </SelectField>
      <InputField
        label="Existencia mínima"
        inputMode="decimal"
        value={v.minStock}
        onChange={(e) => setV({ ...v, minStock: e.target.value })}
        error={errors.minStock}
        hint="Para alertas de stock bajo (fase 3)."
      />
      {kind === 'producto' && (
        <div className="flex flex-col gap-2">
          <InputField
            label="Precio de venta (C$)"
            inputMode="decimal"
            value={v.salePrice}
            onChange={(e) => setV({ ...v, salePrice: e.target.value })}
            error={errors.salePrice}
            hint={
              row?.currentPrice
                ? `Vigente: ${formatCurrency(row.currentPrice)}. Un cambio se aplica desde hoy.`
                : 'Vacío = pendiente.'
            }
          />
          <FlagHint flag={priceFlag} onPick={(value) => setV((s) => ({ ...s, salePrice: String(value) }))} />
        </div>
      )}
      <div className="sm:col-span-2">
        <Switch
          label="Activo"
          description="Un artículo inactivo no se ofrece en ventas ni consumos."
          checked={v.isActive}
          onChange={(isActive) => setV({ ...v, isActive })}
        />
      </div>
    </form>
  )
}

// ─────────────────────────────────────────────────────────────── Servicios
export function ServiceEditor({ target, onClose }: { target: Target<ServiceRow>; onClose: () => void }) {
  const formId = useId()
  const save = useCatalogAction(
    async (g, v: { id: string | null; input: Parameters<typeof g.catalog.saveService>[1]; price: number | null }) => {
      const id = await g.catalog.saveService(v.id, v.input)
      if (v.price !== null) await g.catalog.setServicePrice(id, v.price)
    },
    { success: 'Servicio guardado', invalidate: [queryKeys.services, queryKeys.reviewFlags] },
  )
  const row = target === 'new' ? null : target
  return (
    <EditorDialog
      open={target !== null}
      onClose={onClose}
      formId={formId}
      saving={save.isPending}
      title={row ? `Editar ${row.name}` : 'Agregar servicio'}
      description="La tarifa y la duración se definen aquí; la fuente solo muestra importes observados."
    >
      {target !== null && (
        <ServiceForm
          key={row?.id ?? 'new'}
          row={row}
          formId={formId}
          onValid={(input, price) => save.mutate({ id: row?.id ?? null, input, price }, { onSuccess: onClose })}
        />
      )}
    </EditorDialog>
  )
}

function ServiceForm({
  row,
  formId,
  onValid,
}: {
  row: ServiceRow | null
  formId: string
  onValid: (input: { name: string; durationMinutes: number | null; isActive: boolean }, price: number | null) => void
}) {
  const flags = useOpenFlags()
  const priceFlag = flags.find(row?.sourceKey ?? null, 'price')
  const durationFlag = flags.find(row?.sourceKey ?? null, 'duration_minutes')
  const [v, setV] = useState({
    name: row?.name ?? '',
    durationMinutes: row?.durationMinutes ? String(row.durationMinutes) : '',
    isActive: row?.isActive ?? true,
    price: moneyText(row?.currentPrice ?? null),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = serviceSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    const { price, ...input } = parsed.data
    onValid(input, sameMoney(price, row?.currentPrice ?? null) ? null : price)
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
      <div className="flex flex-col gap-2">
        <InputField
          label="Tarifa (C$)"
          inputMode="decimal"
          value={v.price}
          onChange={(e) => setV({ ...v, price: e.target.value })}
          error={errors.price}
          hint={
            row?.currentPrice
              ? `Vigente: ${formatCurrency(row.currentPrice)}. Un cambio se aplica desde hoy.`
              : 'Vacío = pendiente.'
          }
        />
        <FlagHint flag={priceFlag} onPick={(value) => setV((s) => ({ ...s, price: String(value) }))} />
      </div>
      <div className="flex flex-col gap-2">
        <InputField
          label="Duración (minutos)"
          inputMode="numeric"
          value={v.durationMinutes}
          onChange={(e) => setV({ ...v, durationMinutes: e.target.value })}
          error={errors.durationMinutes}
          hint="Necesaria para agendar (fase 2)."
        />
        <FlagHint flag={durationFlag} />
      </div>
      <div className="sm:col-span-2">
        <Switch
          label="Activo"
          description="Un servicio inactivo no se ofrece en la agenda ni en caja."
          checked={v.isActive}
          onChange={(isActive) => setV({ ...v, isActive })}
        />
      </div>
    </form>
  )
}

// ─────────────────────────────────────────────────────────────── Personal
export function StaffEditor({ target, onClose }: { target: Target<StaffMember>; onClose: () => void }) {
  const formId = useId()
  const row = target === 'new' ? null : target
  const compensation = useCompensation(row?.id ?? null)
  const save = useCatalogAction(
    async (
      g,
      v: {
        id: string | null
        input: Parameters<typeof g.catalog.saveStaff>[1]
        compensation: Parameters<typeof g.catalog.setCompensation>[1] | null
      },
    ) => {
      const id = await g.catalog.saveStaff(v.id, v.input)
      if (v.compensation) await g.catalog.setCompensation(id, v.compensation)
    },
    {
      success: 'Personal guardado',
      invalidate: [queryKeys.staff, queryKeys.reviewFlags, ['catalog', 'compensation']],
    },
  )
  const loading = row !== null && compensation.isLoading
  return (
    <EditorDialog
      open={target !== null}
      onClose={onClose}
      formId={formId}
      saving={save.isPending}
      title={row ? `Editar ${row.fullName}` : 'Agregar persona'}
      description="La base salarial es confidencial: solo se muestra al editar."
    >
      {target !== null &&
        (loading ? (
          <div className="flex justify-center py-10">
            <Spinner label="Cargando base salarial" />
          </div>
        ) : (
          <StaffForm
            key={row?.id ?? 'new'}
            row={row}
            salary={compensation.data?.monthlyBaseSalary ?? null}
            divisor={compensation.data?.salaryDayDivisor ?? null}
            formId={formId}
            onValid={(input, comp) =>
              save.mutate({ id: row?.id ?? null, input, compensation: comp }, { onSuccess: onClose })
            }
          />
        ))}
    </EditorDialog>
  )
}

function StaffForm({
  row,
  salary,
  divisor,
  formId,
  onValid,
}: {
  row: StaffMember | null
  salary: string | null
  divisor: number | null
  formId: string
  onValid: (
    input: { fullName: string; roleTitle: string | null; isTechnician: boolean; isActive: boolean },
    compensation: { monthlyBaseSalary: number | null; salaryDayDivisor: number } | null,
  ) => void
}) {
  const flags = useOpenFlags()
  const salaryFlag = flags.find(row?.sourceKey ?? null, 'monthly_base_salary')
  const technicianFlag = flags.find(row?.sourceKey ?? null, 'is_technician')
  const [v, setV] = useState({
    fullName: row?.fullName ?? '',
    roleTitle: row?.roleTitle ?? '',
    isTechnician: row?.isTechnician ?? false,
    isActive: row?.isActive ?? true,
    monthlyBaseSalary: moneyText(salary),
    salaryDayDivisor: String(divisor ?? 30),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = staffSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    const { monthlyBaseSalary, salaryDayDivisor, ...input } = parsed.data
    const salaryChanged = monthlyBaseSalary !== (salary === null ? null : Number(salary))
    const divisorChanged = salaryDayDivisor !== (divisor ?? 30)
    onValid(input, !row || salaryChanged || divisorChanged ? { monthlyBaseSalary, salaryDayDivisor } : null)
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <InputField
        label="Nombre completo"
        required
        autoFocus
        value={v.fullName}
        onChange={(e) => setV({ ...v, fullName: e.target.value })}
        error={errors.fullName}
      />
      <InputField
        label="Cargo"
        value={v.roleTitle}
        onChange={(e) => setV({ ...v, roleTitle: e.target.value })}
        error={errors.roleTitle}
      />
      <div className="flex flex-col gap-2">
        <InputField
          label="Salario mensual base (C$)"
          inputMode="decimal"
          value={v.monthlyBaseSalary}
          onChange={(e) => setV({ ...v, monthlyBaseSalary: e.target.value })}
          error={errors.monthlyBaseSalary}
          hint={salary ? 'Un cambio se aplica desde hoy.' : 'Vacío = pendiente.'}
        />
        <FlagHint flag={salaryFlag} onPick={(value) => setV((s) => ({ ...s, monthlyBaseSalary: String(value) }))} />
      </div>
      <InputField
        label="Divisor diario"
        inputMode="numeric"
        value={v.salaryDayDivisor}
        onChange={(e) => setV({ ...v, salaryDayDivisor: e.target.value })}
        error={errors.salaryDayDivisor}
        hint="Días por mes para el salario diario."
      />
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Switch
          label="Atiende pacientes (técnico)"
          description="Aparece como columna en la agenda."
          checked={v.isTechnician}
          onChange={(isTechnician) => setV({ ...v, isTechnician })}
        />
        <FlagHint flag={technicianFlag} />
      </div>
      <div className="sm:col-span-2">
        <Switch
          label="Activo"
          description="El personal inactivo no aparece en agenda ni planilla."
          checked={v.isActive}
          onChange={(isActive) => setV({ ...v, isActive })}
        />
      </div>
    </form>
  )
}
