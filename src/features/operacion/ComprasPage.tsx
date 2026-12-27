import { useAuth } from '@/auth/AuthContext'
import { Ban, Banknote, Eye, Plus, ShoppingBag, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { PeriodPicker } from '@/components/PeriodPicker'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { InputField, SelectField } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { QueryState } from '@/components/ui/QueryState'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useCommerceAction, useItems, usePurchases, useSuppliers, useWarehouses } from '@/data/queries'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import { initialPeriod, type PeriodValue } from '@/lib/period'
import { useRequestId } from '@/lib/request-id'
import { getModule } from '@/navigation/modules'
import type { Purchase } from '@/types/operations'
import { parseMoney, round2 } from './money'
import { useActiveMethods } from './hooks'
import { CashHint } from './CashAvailability'
import { cashShortage, useCashAvailable } from './cash-funds'
import { MoneyField, PaymentMethodFields, VoidDialog } from './shared'
import { useSearchParams } from 'react-router'
import { useSite } from '@/features/site'

/** Compras de productos e insumos: entran al almacén con su costo; el saldo no pagado queda por pagar. */
export function ComprasPage() {
  const module = getModule('compras')
  const [period, setPeriod] = useState<PeriodValue>(() => initialPeriod('mes'))
  const query = usePurchases({ from: period.from, to: period.to })
  const [params, setParams] = useSearchParams()
  // «Nuevo» desde el Inicio o el menú rápido abre el formulario directamente.
  const canWrite = useAuth().can('finance.write')
  const [creating, setCreating] = useState(canWrite && params.get('nuevo') === 'compra')
  const closeCreate = () => {
    setCreating(false)
    if (params.has('nuevo')) setParams({}, { replace: true })
  }
  const [paying, setPaying] = useState<Purchase | null>(null)
  const [viewing, setViewing] = useState<Purchase | null>(null)
  const [voiding, setVoiding] = useState<Purchase | null>(null)
  const voidPurchase = useCommerceAction((g, v: { id: string; reason: string }) =>
    g.operations.voidPurchase(v.id, v.reason),
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={module.label}
        description="La mercadería entra al almacén; lo que no se paga queda como saldo por pagar."
        actions={
          canWrite && (
            <Button variant="accent" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              Registrar compra
            </Button>
          )
        }
      />
      <Card>
        <div className="border-b border-line p-4">
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
        <QueryState query={query}>
          {(rows) => {
            const active = rows.filter((r) => r.status === 'registrada')
            const total = active.reduce((s, r) => s + Number(r.total), 0)
            const owed = active.reduce((s, r) => s + Number(r.balance), 0)
            return rows.length === 0 ? (
              <EmptyState
                compact
                icon={<ShoppingBag className="size-5" />}
                title="No hay compras en este período"
                description="Use «Registrar compra» al recibir mercadería."
              />
            ) : (
              <>
                <DataTable<Purchase>
                  rows={rows}
                  caption="Compras"
                  getRowKey={(r) => r.id}
                  columns={[
                    {
                      key: 's',
                      header: 'Proveedor',
                      primary: true,
                      cell: (r) => (
                        <span className="flex flex-col">
                          <span className="font-medium text-ink-900">{r.supplierName}</span>
                          <span className="text-xs text-ink-500">
                            {r.number}
                            {r.invoiceRef ? ` · Fact. ${r.invoiceRef}` : ''}
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: 'd',
                      header: 'Fecha',
                      cell: (r) => formatDateKey(r.businessDate, { day: 'numeric', month: 'short' }),
                    },
                    {
                      key: 'st',
                      header: 'Estado',
                      cell: (r) =>
                        r.status === 'anulada' ? (
                          <Badge tone="danger">Anulada</Badge>
                        ) : Number(r.balance) > 0 ? (
                          <Badge tone="warning">Debe {formatCurrency(r.balance)}</Badge>
                        ) : (
                          <Badge tone="success">Pagada</Badge>
                        ),
                    },
                    {
                      key: 't',
                      header: 'Total',
                      className: 'text-right tabular-nums',
                      cell: (r) => (
                        <span className={r.status === 'anulada' ? 'text-ink-500 line-through' : 'font-medium'}>
                          {formatCurrency(r.total)}
                        </span>
                      ),
                    },
                  ]}
                  actions={(r) => (
                    <>
                      <IconButton label={`Ver ${r.number}`} onClick={() => setViewing(r)}>
                        <Eye className="size-4" />
                      </IconButton>
                      {canWrite && r.status === 'registrada' && Number(r.balance) > 0 && (
                        <IconButton label={`Pagar ${r.number}`} onClick={() => setPaying(r)}>
                          <Banknote className="size-4" />
                        </IconButton>
                      )}
                      {canWrite && r.status === 'registrada' && (
                        <IconButton label={`Anular ${r.number}`} onClick={() => setVoiding(r)}>
                          <Ban className="size-4" />
                        </IconButton>
                      )}
                    </>
                  )}
                />
                <p className="flex flex-wrap justify-between gap-2 border-t border-line px-5 py-3 text-sm text-ink-600">
                  <span>
                    {active.length} {active.length === 1 ? 'compra' : 'compras'} · por pagar {formatCurrency(owed)}
                  </span>
                  <span className="font-semibold text-ink-900 tabular-nums">Total {formatCurrency(total)}</span>
                </p>
              </>
            )
          }}
        </QueryState>
      </Card>
      <PurchaseDialog open={creating} onClose={closeCreate} />
      <PayDialog purchase={paying} onClose={() => setPaying(null)} />
      <DetailDialog purchase={viewing} onClose={() => setViewing(null)} />
      <VoidDialog
        open={voiding !== null}
        title={`Anular la compra ${voiding?.number ?? ''}`}
        explanation="La mercadería sale del almacén como devolución al proveedor y los pagos se revierten. Solo es posible si aún hay existencias suficientes."
        onClose={() => setVoiding(null)}
        onConfirm={(reason) => voidPurchase.mutateAsync({ id: voiding!.id, reason })}
        done="Compra anulada"
      />
    </div>
  )
}

interface DraftLine {
  key: number
  itemId: string
  quantity: string
  unitCost: string
}

function PurchaseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const suppliers = useSuppliers()
  const items = useItems()
  const warehouses = useWarehouses()
  const methods = useActiveMethods()
  const toast = useToast()
  const request = useRequestId()
  const [supplierId, setSupplierId] = useState('')
  const [newSupplier, setNewSupplier] = useState('')
  const [warehouseChoice, setWarehouseId] = useState('')
  const [invoiceRef, setInvoiceRef] = useState('')
  const [date, setDate] = useState(clinicDateKey())
  const [lines, setLines] = useState<DraftLine[]>([{ key: 1, itemId: '', quantity: '1', unitCost: '' }])
  const [mode, setMode] = useState<'contado' | 'credito'>('contado')
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive)
  const warehouseId = warehouseChoice || activeWarehouses[0]?.id || ''
  const methodId = methodChoice || methods[0]?.id || ''
  const method = methods.find((m) => m.id === methodId)
  const branchId = activeWarehouses.find((w) => w.id === warehouseId)?.branchId
  const available = useCashAvailable(branchId)
  const purpose = activeWarehouses.find((w) => w.id === warehouseId)?.purpose
  // Misma regla que la base de datos: el almacén de venta no recibe suministros; el clínico, no productos.
  const activeItems = (items.data ?? [])
    .filter((i) => i.isActive)
    .filter(
      (i) => !(purpose === 'venta' && i.kind === 'suministro') && !(purpose === 'clinico' && i.kind === 'producto'),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
  const activeSuppliers = (suppliers.data ?? []).filter((s) => s.isActive)
  const saveSupplier = useCommerceAction((g, name: string) => g.operations.saveSupplier(null, { name }))
  const record = useCommerceAction((g, input: Parameters<typeof g.operations.recordPurchase>[0]) =>
    g.operations.recordPurchase(input),
  )

  const parsed = lines.map((l) => ({ ...l, q: parseMoney(l.quantity), c: parseMoney(l.unitCost) }))
  const total = round2(parsed.reduce((s, l) => s + (l.q ?? 0) * (l.c ?? 0), 0))

  const close = () => {
    setSupplierId('')
    setNewSupplier('')
    setInvoiceRef('')
    setDate(clinicDateKey())
    setLines([{ key: 1, itemId: '', quantity: '1', unitCost: '' }])
    setMode('contado')
    setReference('')
    setError(null)
    request.reset()
    onClose()
  }

  const update = (key: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const submit = async () => {
    setError(null)
    const valid = parsed.filter((l) => l.itemId)
    if (valid.length === 0) return setError('Agregue al menos un producto.')
    if (valid.some((l) => !l.q || l.c === null)) return setError('Revise cantidades y costos.')
    if (!warehouseId) return setError('Configure un almacén.')
    const shortage = mode === 'contado' ? cashShortage(method, total, available) : null
    if (shortage) return setError(`${shortage} También puede guardarla «Al crédito».`)
    let supplier = supplierId
    try {
      if (supplier === '__new') {
        if (!newSupplier.trim()) return setError('Escriba el nombre del proveedor.')
        supplier = await saveSupplier.mutateAsync(newSupplier.trim())
        setSupplierId(supplier)
      }
      if (!supplier) return setError('Elija el proveedor.')
      const input = {
        supplierId: supplier,
        warehouseId,
        businessDate: date,
        invoiceRef: invoiceRef.trim() || null,
        lines: valid.map((l) => ({ itemId: l.itemId, quantity: l.q!, unitCost: l.c! })),
        payments:
          mode === 'contado' && total > 0
            ? [{ paymentMethodId: methodId, amount: total, reference: reference.trim() || null }]
            : [],
      }
      await record.mutateAsync({ ...input, requestId: request.idFor(input) })
      toast.success('Compra registrada', mode === 'credito' ? `Queda por pagar ${formatCurrency(total)}` : undefined)
      close()
    } catch (e) {
      setError(toAppError(e).message)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      size="xl"
      title="Registrar compra"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={record.isPending || saveSupplier.isPending} onClick={submit}>
            Guardar compra · {formatCurrency(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Proveedor" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">Elija…</option>
            {activeSuppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="__new">+ Proveedor nuevo</option>
          </SelectField>
          {supplierId === '__new' ? (
            <InputField
              label="Nombre del proveedor nuevo"
              required
              value={newSupplier}
              onChange={(e) => setNewSupplier(e.target.value)}
            />
          ) : (
            <InputField label="N.º de factura" value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} />
          )}
          {activeWarehouses.length > 1 && (
            <SelectField label="Almacén" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {activeWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </SelectField>
          )}
          <InputField
            label="Fecha"
            type="date"
            max={clinicDateKey()}
            value={date}
            onChange={(e) => setDate(e.target.value || clinicDateKey())}
          />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink-800">Productos e insumos</legend>
          {lines.map((l) => {
            const p = parsed.find((x) => x.key === l.key)!
            return (
              <div key={l.key} className="grid grid-cols-[1fr_5rem_7rem_auto] items-end gap-2">
                <SelectField
                  label="Artículo"
                  value={l.itemId}
                  onChange={(e) => update(l.key, { itemId: e.target.value })}
                >
                  <option value="">Elija…</option>
                  {activeItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.unitName})
                    </option>
                  ))}
                </SelectField>
                <InputField
                  label="Cant."
                  inputMode="decimal"
                  value={l.quantity}
                  onChange={(e) => update(l.key, { quantity: e.target.value })}
                />
                <MoneyField label="Costo unit." value={l.unitCost} onChange={(v) => update(l.key, { unitCost: v })} />
                <IconButton
                  label="Quitar línea"
                  disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                >
                  <Trash2 className="size-4" />
                </IconButton>
                {p.q && p.c !== null && (
                  <p className="col-span-4 -mt-1 text-right text-xs text-ink-500 tabular-nums">
                    Subtotal {formatCurrency(round2(p.q * p.c))}
                  </p>
                )}
              </div>
            )
          })}
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            icon={<Plus className="size-4" />}
            onClick={() =>
              setLines((ls) => [
                ...ls,
                { key: Math.max(...ls.map((x) => x.key)) + 1, itemId: '', quantity: '1', unitCost: '' },
              ])
            }
          >
            Agregar artículo
          </Button>
        </fieldset>

        <div className="flex flex-col gap-3 rounded-xl border border-line p-4">
          <SegmentedControl
            label="Forma de pago"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'contado', label: 'Pagada ahora' },
              { value: 'credito', label: 'Al crédito' },
            ]}
          />
          {mode === 'contado' ? (
            <>
              <PaymentMethodFields
                methods={methods}
                methodId={methodId}
                onMethod={setMethodId}
                reference={reference}
                onReference={setReference}
              />
              <CashHint method={method} amount={total || null} available={available} />
            </>
          ) : (
            <p className="text-sm text-ink-600">Todo el monto queda por pagar. Registre los abonos desde la lista.</p>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function PayDialog({ purchase, onClose }: { purchase: Purchase | null; onClose: () => void }) {
  const methods = useActiveMethods()
  const toast = useToast()
  const request = useRequestId()
  const [amount, setAmount] = useState('')
  const [methodChoice, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const methodId = methodChoice || methods[0]?.id || ''
  const method = methods.find((m) => m.id === methodId)
  const warehouses = useWarehouses()
  const available = useCashAvailable(warehouses.data?.find((w) => w.id === purchase?.warehouseId)?.branchId)
  const action = useCommerceAction((g, v: Parameters<typeof g.operations.payPurchase>[0]) =>
    g.operations.payPurchase(v),
  )
  const close = () => {
    setAmount('')
    setReference('')
    setError(null)
    request.reset()
    onClose()
  }
  const submit = () => {
    if (!purchase) return
    const value = parseMoney(amount || purchase.balance)
    if (!value) return setError('Escriba el monto.')
    if (value > Number(purchase.balance)) return setError(`El saldo es ${formatCurrency(purchase.balance)}.`)
    const shortage = cashShortage(method, value, available)
    if (shortage) return setError(shortage)
    const input = {
      purchaseId: purchase.id,
      paymentMethodId: methodId,
      amount: value,
      reference: reference.trim() || null,
    }
    action.mutate(
      { ...input, requestId: request.idFor(input) },
      {
        onSuccess: () => {
          toast.success('Pago registrado')
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  return (
    <Dialog
      open={purchase !== null}
      onClose={close}
      size="sm"
      title={`Pagar ${purchase?.number ?? ''}`}
      description={purchase ? `${purchase.supplierName} · saldo ${formatCurrency(purchase.balance)}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={action.isPending} onClick={submit}>
            Registrar pago
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <MoneyField
          label="Monto"
          value={amount}
          onChange={setAmount}
          hint="Vacío = pagar el saldo completo."
          autoFocus
        />
        <PaymentMethodFields
          methods={methods}
          methodId={methodId}
          onMethod={setMethodId}
          reference={reference}
          onReference={setReference}
        />
        <CashHint method={method} amount={parseMoney(amount || (purchase?.balance ?? ''))} available={available} />
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function DetailDialog({ purchase, onClose }: { purchase: Purchase | null; onClose: () => void }) {
  const { multiWarehouse } = useSite()
  return (
    <Dialog open={purchase !== null} onClose={onClose} title={purchase ? `Compra ${purchase.number}` : 'Compra'}>
      {purchase && (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            {purchase.supplierName} · {multiWarehouse && `${purchase.warehouseName} · `}
            {formatDateKey(purchase.businessDate, { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
          {purchase.status === 'anulada' && (
            <p className="font-semibold text-rose-700">Anulada: {purchase.voidReason}</p>
          )}
          <table className="w-full">
            <tbody>
              {purchase.lines.map((l) => (
                <tr key={l.lineNo} className="border-b border-ink-100">
                  <td className="py-1">{l.itemName}</td>
                  <td className="py-1 text-right tabular-nums">
                    {Number(l.quantity)} × {formatCurrency(l.unitCost)}
                  </td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-right font-semibold tabular-nums">Total {formatCurrency(purchase.total)}</p>
          <h3 className="font-semibold">Pagos</h3>
          {purchase.payments.length === 0 ? (
            <p className="text-ink-500">Sin pagos.</p>
          ) : (
            <ul>
              {purchase.payments.map((p) => (
                <li key={p.id} className="flex justify-between tabular-nums">
                  <span>
                    {p.entryType === 'reversa' ? 'Reversa · ' : ''}
                    {p.paymentMethodName} · {formatDateKey(p.paidOn, { day: 'numeric', month: 'short' })}
                  </span>
                  <span>{formatCurrency(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-right tabular-nums">Saldo {formatCurrency(purchase.balance)}</p>
        </div>
      )}
    </Dialog>
  )
}
