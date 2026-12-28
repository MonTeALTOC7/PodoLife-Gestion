/**
 * Edición de catálogos precargados: datos, precio/tarifa vigente y base salarial.
 * Los campos que la fuente no trae (o trae contradictorios) se muestran señalados y editables.
 * Un precio, tarifa o salario nuevo se guarda como versión con fecha de inicio (hoy o futura):
 * las vigencias en curso o cerradas no se modifican (lo garantiza la base de datos).
 */
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField, Switch, TextareaField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { queryKeys, useCatalogAction, useCompensation, useServiceCategories, useStaff, useUnits } from '@/data/queries'
import { clinicDateKey, formatCurrency } from '@/lib/format'
import {
  PAY_MODE_LABEL,
  type ItemKind,
  type ItemRow,
  type PayMode,
  type ServiceRow,
  type StaffMember,
} from '@/types/domain'
import { fieldErrors } from '../settings/schemas'
import { FlagHint } from './review'
import { useOpenFlags } from './review-flags'
import { itemSchema, serviceSchema, staffSchema } from './schemas'
import { StaffPayInfo } from './StaffPayInfo'
import { VersionHistory } from './VersionHistory'

type Target<T> = T | 'new' | null

/**
 * Identificador de alta generado al abrir el formulario y conservado mientras siga abierto: un
 * reintento tras un error de red reutiliza el mismo id y no duplica el registro (hallazgo 5).
 */
function useDraftId() {
  const [id] = useState(() => crypto.randomUUID())
  return id
}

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
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Fecha de inicio de una nueva vigencia: hoy o posterior. */
function EffectiveDateField({
  value,
  onChange,
  error,
}: {
  value: string
  onChange: (v: string) => void
  error?: string
}) {
  return (
    <InputField
      label="Vigente desde"
      type="date"
      min={clinicDateKey()}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={error}
      hint="Hoy o una fecha futura. El valor anterior se conserva en el historial."
    />
  )
}

function checkValidFrom(value: string): string | null {
  if (!DATE_RE.test(value)) return 'Fecha no válida.'
  if (value < clinicDateKey()) return 'Las vigencias se registran desde hoy o una fecha futura.'
  return null
}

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
    async (
      g,
      v: {
        id: string | null
        input: Parameters<typeof g.catalog.saveItem>[1]
        price: number | null
        validFrom: string
        draftId: string
      },
    ) => {
      // Una sola transacción: artículo y precio, o nada; el reintento reutiliza `draftId`.
      await g.catalog.saveItem(v.id, v.input, {
        draftId: v.draftId,
        price: v.price === null ? null : { amount: v.price, validFrom: v.validFrom },
      })
    },
    {
      success: 'Artículo guardado',
      invalidate: [queryKeys.items, queryKeys.reviewFlags, ['catalog', 'versions', 'item']],
    },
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
          onValid={(input, price, validFrom, draftId) =>
            save.mutate({ id: row?.id ?? null, input, price, validFrom, draftId }, { onSuccess: onClose })
          }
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
    validFrom: string,
    draftId: string,
  ) => void
}) {
  const draftId = useDraftId()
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
    validFrom: clinicDateKey(),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = itemSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    const { salePrice, ...input } = parsed.data
    const changed = kind === 'producto' && !sameMoney(salePrice, row?.currentPrice ?? null)
    const dateError = changed && salePrice !== null ? checkValidFrom(v.validFrom) : null
    if (dateError) return setErrors({ validFrom: dateError })
    setErrors({})
    onValid(input, changed ? salePrice : null, v.validFrom, draftId)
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
        hint="Para alertas de stock bajo."
      />
      {kind === 'producto' && (
        <div className="flex flex-col gap-2">
          <InputField
            label="Precio de venta (C$)"
            inputMode="decimal"
            value={v.salePrice}
            onChange={(e) => setV({ ...v, salePrice: e.target.value })}
            error={errors.salePrice}
            hint={row?.currentPrice ? `Vigente: ${formatCurrency(row.currentPrice)}.` : 'Vacío = pendiente.'}
          />
          <FlagHint flag={priceFlag} onPick={(value) => setV((s) => ({ ...s, salePrice: String(value) }))} />
        </div>
      )}
      {kind === 'producto' && (
        <EffectiveDateField
          value={v.validFrom}
          onChange={(validFrom) => setV({ ...v, validFrom })}
          error={errors.validFrom}
        />
      )}
      {kind === 'producto' && row && (
        <div className="sm:col-span-2">
          <VersionHistory target="item" id={row.id} label="Precios" />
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
    async (
      g,
      v: {
        id: string | null
        input: Parameters<typeof g.catalog.saveService>[1]
        price: number | null
        validFrom: string
        staffIds: string[] | null
        draftId: string
      },
    ) => {
      await g.catalog.saveService(v.id, v.input, {
        draftId: v.draftId,
        staffIds: v.staffIds,
        price: v.price === null ? null : { amount: v.price, validFrom: v.validFrom },
      })
    },
    {
      success: 'Servicio guardado',
      invalidate: [queryKeys.services, queryKeys.reviewFlags, ['catalog', 'versions', 'service']],
    },
  )
  const row = target === 'new' ? null : target
  return (
    <EditorDialog
      open={target !== null}
      onClose={onClose}
      formId={formId}
      saving={save.isPending}
      title={row ? `Editar ${row.name}` : 'Agregar servicio'}
      description="Defina aquí la tarifa y la duración del servicio."
    >
      {target !== null && (
        <ServiceForm
          key={row?.id ?? 'new'}
          row={row}
          formId={formId}
          onValid={(input, price, validFrom, staffIds, draftId) =>
            save.mutate({ id: row?.id ?? null, input, price, validFrom, staffIds, draftId }, { onSuccess: onClose })
          }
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
  onValid: (
    input: {
      name: string
      durationMinutes: number | null
      isActive: boolean
      categoryId: string | null
      description: string | null
    },
    price: number | null,
    validFrom: string,
    staffIds: string[] | null,
    draftId: string,
  ) => void
}) {
  const draftId = useDraftId()
  const flags = useOpenFlags()
  const categories = useServiceCategories()
  const staff = useStaff()
  const technicians = (staff.data ?? []).filter((m) => m.isTechnician && (m.isActive || row?.staffIds.includes(m.id)))
  const priceFlag = flags.find(row?.sourceKey ?? null, 'price')
  const durationFlag = flags.find(row?.sourceKey ?? null, 'duration_minutes')
  const [v, setV] = useState({
    name: row?.name ?? '',
    durationMinutes: row?.durationMinutes ? String(row.durationMinutes) : '',
    isActive: row?.isActive ?? true,
    price: moneyText(row?.currentPrice ?? null),
    validFrom: clinicDateKey(),
    categoryId: row?.categoryId ?? '',
    description: row?.description ?? '',
  })
  const [staffIds, setStaffIds] = useState<string[]>(row?.staffIds ?? [])
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = serviceSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    const { price, ...rest } = parsed.data
    const changed = price !== null && !sameMoney(price, row?.currentPrice ?? null)
    const dateError = changed ? checkValidFrom(v.validFrom) : null
    if (dateError) return setErrors({ validFrom: dateError })
    if (v.description.length > 1000) return setErrors({ description: 'Máximo 1000 caracteres.' })
    setErrors({})
    const staffChanged = [...staffIds].sort().join() !== [...(row?.staffIds ?? [])].sort().join()
    onValid(
      { ...rest, categoryId: v.categoryId || null, description: v.description.trim() || null },
      changed ? price : null,
      v.validFrom,
      staffChanged ? staffIds : null,
      draftId,
    )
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
          hint={row?.currentPrice ? `Vigente: ${formatCurrency(row.currentPrice)}.` : 'Vacío = pendiente.'}
        />
        <FlagHint flag={priceFlag} onPick={(value) => setV((s) => ({ ...s, price: String(value) }))} />
      </div>
      <EffectiveDateField
        value={v.validFrom}
        onChange={(validFrom) => setV({ ...v, validFrom })}
        error={errors.validFrom}
      />
      <div className="flex flex-col gap-2">
        <InputField
          label="Duración (minutos)"
          inputMode="numeric"
          value={v.durationMinutes}
          onChange={(e) => setV({ ...v, durationMinutes: e.target.value })}
          error={errors.durationMinutes}
          hint="Necesaria para agendar."
        />
        <FlagHint flag={durationFlag} />
      </div>
      <SelectField label="Categoría" value={v.categoryId} onChange={(e) => setV({ ...v, categoryId: e.target.value })}>
        <option value="">Sin categoría</option>
        {(categories.data ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <TextareaField
        label="Descripción"
        value={v.description}
        onChange={(e) => setV({ ...v, description: e.target.value })}
        error={errors.description}
        maxLength={1000}
        containerClassName="sm:col-span-2"
      />
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-medium text-ink-800">Técnicos habilitados</legend>
        <p className="mb-2 text-xs text-ink-500">
          Solo los técnicos marcados pueden atender este servicio en la agenda.
        </p>
        {technicians.length === 0 ? (
          <p className="text-sm text-ink-500">No hay técnicos activos. Márquelos en Personal.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {technicians.map((t) => (
              <label key={t.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-teal-700"
                  checked={staffIds.includes(t.id)}
                  onChange={(e) =>
                    setStaffIds(e.target.checked ? [...staffIds, t.id] : staffIds.filter((x) => x !== t.id))
                  }
                />
                {t.fullName}
                {!t.isActive && <span className="text-xs text-ink-500">(inactivo)</span>}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      {row && (
        <div className="sm:col-span-2">
          <VersionHistory target="service" id={row.id} label="Tarifas" />
        </div>
      )}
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
        draftId: string
      },
    ) => {
      await g.catalog.saveStaff(v.id, v.input, { draftId: v.draftId, compensation: v.compensation })
    },
    {
      success: 'Personal guardado',
      invalidate: [
        queryKeys.staff,
        queryKeys.reviewFlags,
        ['catalog', 'compensation'],
        ['catalog', 'versions', 'salary'],
      ],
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
            payMode={compensation.data?.payMode ?? null}
            formId={formId}
            onValid={(input, comp, draftId) =>
              save.mutate({ id: row?.id ?? null, input, compensation: comp, draftId }, { onSuccess: onClose })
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
  payMode,
  formId,
  onValid,
}: {
  row: StaffMember | null
  salary: string | null
  divisor: number | null
  payMode: PayMode | null
  formId: string
  onValid: (
    input: {
      fullName: string
      roleTitle: string | null
      isTechnician: boolean
      isActive: boolean
      phone: string | null
      hireDate: string | null
    },
    compensation: {
      monthlyBaseSalary: number | null
      salaryDayDivisor: number
      validFrom: string
      payMode: PayMode
    } | null,
    draftId: string,
  ) => void
}) {
  const draftId = useDraftId()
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
    payMode: payMode ?? ('salario_comision' as PayMode),
    validFrom: clinicDateKey(),
    phone: row?.phone ?? '',
    hireDate: row?.hireDate ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = staffSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    const { monthlyBaseSalary, salaryDayDivisor, ...input } = parsed.data
    const salaryChanged = monthlyBaseSalary !== (salary === null ? null : Number(salary))
    const divisorChanged = salaryDayDivisor !== (divisor ?? 30)
    const modeChanged = v.payMode !== (payMode ?? 'salario_comision')
    const compChanged = !row || salaryChanged || divisorChanged || modeChanged
    const dateError = compChanged ? checkValidFrom(v.validFrom) : null
    if (dateError) return setErrors({ validFrom: dateError })
    if (v.phone.trim().length > 40) return setErrors({ phone: 'Máximo 40 caracteres.' })
    if (v.hireDate && !DATE_RE.test(v.hireDate)) return setErrors({ hireDate: 'Fecha no válida.' })
    setErrors({})
    onValid(
      { ...input, phone: v.phone.trim() || null, hireDate: v.hireDate || null },
      compChanged
        ? {
            monthlyBaseSalary: v.payMode === 'solo_comision' ? (monthlyBaseSalary ?? 0) : monthlyBaseSalary,
            salaryDayDivisor,
            validFrom: v.validFrom,
            payMode: v.payMode,
          }
        : null,
      draftId,
    )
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
      <SelectField
        label="Modalidad de pago"
        value={v.payMode}
        onChange={(e) => setV({ ...v, payMode: e.target.value as PayMode })}
        hint={
          v.payMode === 'fijo'
            ? 'No genera comisiones en las ventas.'
            : v.payMode === 'solo_comision'
              ? 'Sin salario ordinario: cobra solo sus comisiones.'
              : 'Salario por días más comisiones de sus ventas.'
        }
      >
        {(Object.keys(PAY_MODE_LABEL) as PayMode[]).map((m) => (
          <option key={m} value={m}>
            {PAY_MODE_LABEL[m]}
          </option>
        ))}
      </SelectField>
      <div className="flex flex-col gap-2">
        <InputField
          label="Salario mensual base (C$)"
          inputMode="decimal"
          value={v.monthlyBaseSalary}
          onChange={(e) => setV({ ...v, monthlyBaseSalary: e.target.value })}
          error={errors.monthlyBaseSalary}
          hint={salary ? 'Un cambio se registra como nueva vigencia.' : 'Vacío = pendiente.'}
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
      <EffectiveDateField
        value={v.validFrom}
        onChange={(validFrom) => setV({ ...v, validFrom })}
        error={errors.validFrom}
      />
      <InputField
        label="Teléfono"
        type="tel"
        value={v.phone}
        onChange={(e) => setV({ ...v, phone: e.target.value })}
        error={errors.phone}
      />
      <InputField
        label="Fecha de ingreso"
        type="date"
        value={v.hireDate}
        onChange={(e) => setV({ ...v, hireDate: e.target.value })}
        error={errors.hireDate}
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
      {row && (
        <div className="flex flex-col gap-4 sm:col-span-2">
          <VersionHistory target="salary" id={row.id} label="Salarios" />
          <StaffPayInfo staffId={row.id} />
        </div>
      )}
    </form>
  )
}
