import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button, IconButton } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField } from '@/components/ui/Field'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useCommerceAction } from '@/data/queries'
import { useRequestId } from '@/lib/request-id'
import type { InventoryDocumentInput, ItemKind, Warehouse } from '@/types/domain'
import {
  buildInventoryInput,
  EXIT_REASONS,
  movementProblems,
  type EntryType,
  type ExitReason,
  type MovementForm,
  type MovementMode,
  fitsWarehouse,
} from './movement'
import type { ItemStock } from './stock'

const TITLES: Record<MovementMode, { title: string; description: string; submit: string }> = {
  entrada: {
    title: 'Registrar entrada',
    description: 'Mercadería que ingresa: compra, donación o existencia inicial contada.',
    submit: 'Guardar entrada',
  },
  salida: {
    title: 'Registrar salida',
    description: 'Lo que sale sin venderse: uso en atención, daños, vencidos o pérdidas.',
    submit: 'Guardar salida',
  },
  ajuste: {
    title: 'Ajustar por conteo',
    description: 'Escriba lo que contó físicamente; el sistema registra la diferencia.',
    submit: 'Guardar ajuste',
  },
  transferir: {
    title: 'Transferir entre almacenes',
    description: 'Sale de un almacén y entra en otro en una sola operación.',
    submit: 'Transferir',
  },
}

const DONE: Record<MovementMode, string> = {
  entrada: 'La entrada quedó registrada.',
  salida: 'La salida quedó registrada.',
  ajuste: 'El ajuste por conteo quedó registrado.',
  transferir: 'La transferencia quedó registrada.',
}

export interface MovementRequest {
  mode: MovementMode
  itemId?: string
  /** Tipo de artículo que se está viendo: define el almacén propuesto. */
  kind?: ItemKind
}

function initialForm(request: MovementRequest, warehouses: Warehouse[], stock: ItemStock[]): MovementForm {
  const item = stock.find((s) => s.itemId === request.itemId)
  const kind = item?.kind ?? request.kind
  // Se propone el almacén propio del tipo de artículo (venta para productos, clínico para insumos).
  const preferred = kind === 'producto' ? 'venta' : 'clinico'
  const warehouse =
    warehouses.find((w) => kind && w.purpose === preferred) ??
    warehouses.find((w) => (kind ? fitsWarehouse(kind, w) : true)) ??
    warehouses[0]
  const countedHere = item?.warehouses.find((w) => w.id === warehouse?.id)?.counted ?? false
  const exitReason: ExitReason = kind === 'producto' ? 'danado' : 'consumo'
  return {
    mode: request.mode,
    entryType: item && !countedHere ? 'inicial' : 'compra',
    exitReason,
    warehouseId: warehouse?.id ?? '',
    targetWarehouseId:
      warehouses.find((w) => w.id !== warehouse?.id && (!item || fitsWarehouse(item.kind, w)))?.id ?? '',
    // Solo la salida y el ajuste proponen un motivo; una transferencia empieza sin nota, para que no
    // quede registrada como «Dañado» en el kárdex.
    reason:
      request.mode === 'ajuste'
        ? 'Conteo físico'
        : request.mode === 'salida'
          ? (EXIT_REASONS.find((r) => r.value === exitReason)?.defaultText ?? '')
          : '',
    reference: '',
    lines: [{ itemId: request.itemId ?? '', quantity: '', unitCost: '' }],
  }
}

export function MovementDialog({
  request,
  onClose,
  warehouses,
  stock,
}: {
  request: MovementRequest | null
  onClose: () => void
  warehouses: Warehouse[]
  stock: ItemStock[]
}) {
  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      size="lg"
      title={request ? TITLES[request.mode].title : ''}
      description={request ? TITLES[request.mode].description : undefined}
    >
      {request && (
        <MovementForm
          key={`${request.mode}-${request.itemId ?? ''}-${request.kind ?? ''}`}
          request={request}
          onDone={onClose}
          warehouses={warehouses}
          stock={stock}
        />
      )}
    </Dialog>
  )
}

function MovementForm({
  request,
  onDone,
  warehouses,
  stock,
}: {
  request: MovementRequest
  onDone: () => void
  warehouses: Warehouse[]
  stock: ItemStock[]
}) {
  const toast = useToast()
  const [form, setForm] = useState<MovementForm>(() => initialForm(request, warehouses, stock))
  const [touched, setTouched] = useState(false)
  const requestId = useRequestId()
  const post = useCommerceAction((g, input: InventoryDocumentInput) => g.commerce.postInventory(input))
  const set = (patch: Partial<MovementForm>) => setForm((f) => ({ ...f, ...patch }))

  const warehouse = warehouses.find((w) => w.id === form.warehouseId)
  const lineKinds = new Set(
    form.lines.map((l) => stock.find((s) => s.itemId === l.itemId)?.kind).filter(Boolean) as ItemKind[],
  )
  const countedIn = (itemId: string, warehouseId: string) =>
    stock.find((s) => s.itemId === itemId)?.warehouses.find((w) => w.id === warehouseId)?.counted ?? false
  const quantityIn = (itemId: string, warehouseId: string) =>
    stock.find((s) => s.itemId === itemId)?.warehouses.find((w) => w.id === warehouseId)?.quantity ?? 0

  const options = useMemo(
    () =>
      stock.filter((s) => {
        if (!fitsWarehouse(s.kind, warehouse)) return false
        if (form.mode === 'entrada') return form.entryType === 'inicial' ? !countedIn(s.itemId, form.warehouseId) : true
        if (form.mode === 'salida' && form.exitReason === 'consumo') return s.kind === 'suministro'
        if (form.mode === 'ajuste') return true
        return countedIn(s.itemId, form.warehouseId)
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stock, warehouse, form.mode, form.entryType, form.exitReason, form.warehouseId],
  )
  const targets = warehouses.filter(
    (w) => w.id !== form.warehouseId && [...lineKinds].every((k) => fitsWarehouse(k, w)),
  )

  const problems = movementProblems(form)
  const reasons = EXIT_REASONS.filter((r) => !r.only || [...lineKinds].every((k) => k === r.only))

  const submit = () => {
    setTouched(true)
    if (problems.length > 0 || post.isPending) return
    const draft = buildInventoryInput(form)
    post.mutate(
      { ...draft, requestId: requestId.idFor(draft) },
      {
        onSuccess: () => {
          toast.success('Inventario actualizado', DONE[form.mode])
          onDone()
        },
        onError: (e) => toast.error('No se guardó el movimiento', toAppError(e).message),
      },
    )
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {form.mode === 'entrada' && (
        <SegmentedControl<EntryType>
          label="Tipo de entrada"
          value={form.entryType}
          onChange={(entryType) => set({ entryType, lines: [{ itemId: '', quantity: '', unitCost: '' }] })}
          options={[
            { value: 'compra', label: 'Compra o ingreso' },
            { value: 'inicial', label: 'Existencia inicial (conteo)' },
          ]}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {warehouses.length > 1 && (
          <SelectField
            label={form.mode === 'transferir' ? 'Desde' : 'Almacén'}
            value={form.warehouseId}
            onChange={(e) => set({ warehouseId: e.target.value, lines: [{ itemId: '', quantity: '', unitCost: '' }] })}
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </SelectField>
        )}
        {form.mode === 'transferir' && (
          <SelectField
            label="Hacia"
            value={form.targetWarehouseId}
            onChange={(e) => set({ targetWarehouseId: e.target.value })}
          >
            <option value="">— Elegir —</option>
            {targets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </SelectField>
        )}
        {form.mode === 'salida' && (
          <SelectField
            label="Motivo"
            value={form.exitReason}
            onChange={(e) => {
              const exitReason = e.target.value as ExitReason
              set({ exitReason, reason: EXIT_REASONS.find((r) => r.value === exitReason)?.defaultText ?? '' })
            }}
          >
            {reasons.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </SelectField>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {form.lines.map((line, index) => {
          const current = line.itemId ? quantityIn(line.itemId, form.warehouseId) : null
          const unit = stock.find((s) => s.itemId === line.itemId)?.unitName
          return (
            <div
              key={index}
              className="grid items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"
            >
              <SelectField
                label="Artículo"
                value={line.itemId}
                onChange={(e) =>
                  set({ lines: form.lines.map((l, i) => (i === index ? { ...l, itemId: e.target.value } : l)) })
                }
                hint={
                  line.itemId && current !== null
                    ? `Existencia actual: ${current} ${unit ?? ''}`.trim()
                    : options.length === 0
                      ? 'No hay artículos disponibles para esta operación.'
                      : undefined
                }
              >
                <option value="">— Elegir —</option>
                {options.map((s) => (
                  <option key={s.itemId} value={s.itemId}>
                    {s.name}
                    {s.sku ? ` (${s.sku})` : ''}
                  </option>
                ))}
              </SelectField>
              <InputField
                label={form.mode === 'ajuste' ? 'Cantidad contada' : 'Cantidad'}
                inputMode="decimal"
                value={line.quantity}
                onChange={(e) =>
                  set({ lines: form.lines.map((l, i) => (i === index ? { ...l, quantity: e.target.value } : l)) })
                }
              />
              {form.lines.length > 1 ? (
                <IconButton
                  label="Quitar artículo"
                  onClick={() => set({ lines: form.lines.filter((_, i) => i !== index) })}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              ) : (
                <span className="hidden sm:block sm:w-10" />
              )}
              {form.mode === 'entrada' && (
                <InputField
                  containerClassName="sm:col-span-2"
                  label="Costo unitario C$ (opcional)"
                  inputMode="decimal"
                  value={line.unitCost}
                  hint="Si no tiene la factura, déjelo vacío: el valor quedará pendiente."
                  onChange={(e) =>
                    set({ lines: form.lines.map((l, i) => (i === index ? { ...l, unitCost: e.target.value } : l)) })
                  }
                />
              )}
            </div>
          )
        })}
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          icon={<Plus className="size-4" />}
          onClick={() => set({ lines: [...form.lines, { itemId: '', quantity: '', unitCost: '' }] })}
        >
          Agregar otro artículo
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {(form.mode === 'ajuste' || form.mode === 'salida' || form.mode === 'transferir') && (
          <InputField
            label={form.mode === 'transferir' ? 'Nota (opcional)' : 'Motivo'}
            value={form.reason}
            required={form.mode !== 'transferir' && !(form.mode === 'salida' && form.exitReason === 'consumo')}
            onChange={(e) => set({ reason: e.target.value })}
          />
        )}
        {(form.mode === 'entrada' || (form.mode === 'salida' && form.exitReason === 'devolucion')) && (
          <InputField
            label="Referencia (opcional)"
            placeholder="Factura, proveedor…"
            value={form.reference}
            onChange={(e) => set({ reference: e.target.value })}
          />
        )}
      </div>

      {touched && problems.length > 0 && (
        <Alert tone="warning" title="Revise antes de guardar">
          <ul className="list-disc pl-4">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      )}

      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" variant="accent" loading={post.isPending}>
          {TITLES[form.mode].submit}
        </Button>
      </div>
    </form>
  )
}
