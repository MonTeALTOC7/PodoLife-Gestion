import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthContext'
import { DocumentKpis } from '@/components/print/PrintDocument'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useCommerceAction, useItemCosts, useProfitabilityReport } from '@/data/queries'
import { sheet } from '@/lib/export-excel'
import { clinicDateKey, formatCurrency, formatDateKey } from '@/lib/format'
import type { CostCatalogRow, ProfitabilityProduct, ProfitabilityService } from '@/types/operations'
import { parseMoney } from '../operacion/money'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

const DAY = { day: 'numeric', month: 'short', year: 'numeric' } as const
const KIND_LABEL = { fabricacion: 'Fabricación', adquisicion: 'Compra' } as const

const productCols: ReportColumn<ProfitabilityProduct>[] = [
  { header: 'Producto', value: (r) => r.name + (r.isManufactured ? ' (fabricación propia)' : ''), width: 34 },
  { header: 'Unid.', value: (r) => Number(r.units), type: 'number' },
  { header: 'Venta neta', value: (r) => r.net, type: 'money' },
  { header: 'Costo real', value: (r) => r.cost, type: 'money' },
  { header: 'Margen', value: (r) => r.margin, type: 'money' },
  { header: 'Comisiones', value: (r) => r.commissions, type: 'money' },
  { header: 'Contribución', value: (r) => r.contribution, type: 'money' },
]

const serviceCols: ReportColumn<ProfitabilityService>[] = [
  { header: 'Servicio', value: (r) => r.name, width: 34 },
  { header: 'Categoría', value: (r) => r.category ?? '—', width: 16 },
  { header: 'Atenciones', value: (r) => r.count, type: 'number' },
  { header: 'Venta neta', value: (r) => r.net, type: 'money' },
  { header: 'Comisiones', value: (r) => r.commissions, type: 'money' },
  { header: 'Después de comisiones', value: (r) => r.contribution, type: 'money' },
]

const pct = (part: string | null, whole: string | null) =>
  part === null || whole === null || Number(whole) === 0
    ? null
    : `${Math.round((Number(part) / Number(whole)) * 1000) / 10}%`

const catalogCols: ReportColumn<CostCatalogRow>[] = [
  { header: 'Producto', value: (r) => r.name, width: 30 },
  { header: 'Precio venta', value: (r) => r.currentPrice, type: 'money' },
  { header: 'Costo referencia', value: (r) => r.referenceCost, type: 'money' },
  { header: 'Origen', value: (r) => (r.referenceCostKind ? KIND_LABEL[r.referenceCostKind] : '—'), width: 12 },
  { header: 'Mayorista', value: (r) => r.wholesalePrice, type: 'money' },
  { header: 'Margen ref.', value: (r) => pct(diff(r.currentPrice, r.referenceCost), r.currentPrice), width: 10 },
  { header: 'Existencia', value: (r) => (r.stockQuantity === null ? null : Number(r.stockQuantity)), type: 'number' },
  { header: 'Costo promedio', value: (r) => r.stockAvgCost, type: 'money' },
]

function diff(a: string | null, b: string | null) {
  return a === null || b === null ? null : String(Number(a) - Number(b))
}

function sum<T extends object>(rows: readonly T[], key: string) {
  return Math.round(rows.reduce((s, r) => s + Number((r as Record<string, unknown>)[key] ?? 0), 0) * 100) / 100
}

/**
 * Rentabilidad: margen con el costo real reconocido por inventario (promedio ponderado al vender),
 * comisiones de cada venta y la ficha de costos y precios de referencia. El costo de fabricación es
 * informativo: no reemplaza el costo real.
 */
export function ProfitabilityReportView({ from, to }: { from: string; to: string }) {
  const query = useProfitabilityReport({ from, to })
  const { can } = useAuth()
  const [registering, setRegistering] = useState(false)
  const head = (title: string) => [title, `Período: ${periodLabel(from, to)}`]
  return (
    <QueryState query={query}>
      {(data) => {
        const net = sum<object>([...data.products, ...data.services], 'net')
        const commissions = sum<object>([...data.products, ...data.services], 'commissions')
        const productCost = sum(data.products, 'cost')
        const withoutCost = data.products.reduce((s, p) => s + p.linesWithoutCost, 0)
        const kpis = [
          { label: 'Venta neta', value: formatCurrency(net) },
          { label: 'Costo real de productos', value: formatCurrency(productCost) },
          { label: 'Comisiones', value: formatCurrency(commissions) },
          {
            label: withoutCost ? 'Contribución (incompleta)' : 'Contribución',
            value: formatCurrency(net - productCost - commissions),
            strong: true,
          },
        ]
        const body = (
          <>
            {withoutCost > 0 && (
              <Alert tone="warning" title="Costo incompleto">
                {withoutCost} línea(s) de venta no tienen costo registrado en inventario: su margen no se calcula.
              </Alert>
            )}
            <ReportTable
              caption="Productos vendidos"
              columns={productCols}
              rows={data.products}
              getKey={(r) => r.itemId}
              totals={
                data.products.length
                  ? [
                      'Total',
                      null,
                      sum(data.products, 'net'),
                      productCost,
                      sum(data.products, 'margin'),
                      sum(data.products, 'commissions'),
                      sum(data.products, 'contribution'),
                    ]
                  : undefined
              }
              empty="No se vendieron productos en el período."
            />
            <ReportTable
              caption="Servicios"
              columns={serviceCols}
              rows={data.services}
              getKey={(r) => r.serviceId}
              totals={
                data.services.length
                  ? [
                      'Total',
                      null,
                      sum(data.services, 'count'),
                      sum(data.services, 'net'),
                      sum(data.services, 'commissions'),
                      sum(data.services, 'contribution'),
                    ]
                  : undefined
              }
              empty="No se cobraron servicios en el período."
            />
            <ReportTable
              caption="Costos y precios de referencia (hoy)"
              columns={catalogCols}
              rows={data.catalog}
              getKey={(r) => r.itemId}
              empty="No hay productos activos."
            />
            <p className="text-xs text-ink-600">
              El margen usa el costo real de inventario de cada venta. El costo de referencia (fabricación o compra) y
              el precio mayorista son informativos: sirven para revisar precios, no cambian el costo reconocido. Las
              participaciones de fabricación no son comisiones del personal y no se incluyen aquí.
            </p>
          </>
        )
        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-sm text-ink-600">
                Cuánto deja cada producto y servicio después de su costo real y las comisiones.
              </p>
              <div className="flex flex-wrap gap-2">
                {can('catalog.write') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Plus className="size-4" />}
                    onClick={() => setRegistering(true)}
                  >
                    Registrar costo
                  </Button>
                )}
                <ReportActions
                  title="Rentabilidad, costos y precios"
                  from={from}
                  to={to}
                  printContent={() => (
                    <>
                      <DocumentKpis items={kpis} />
                      {body}
                    </>
                  )}
                  sheets={() => [
                    sheet({
                      name: 'Productos',
                      title: head('Rentabilidad por producto'),
                      columns: toExcelColumns(productCols),
                      rows: data.products,
                    }),
                    sheet({
                      name: 'Servicios',
                      title: head('Rentabilidad por servicio'),
                      columns: toExcelColumns(serviceCols),
                      rows: data.services,
                    }),
                    sheet({
                      name: 'Costos y precios',
                      title: ['Costos y precios de referencia', `Emitido: ${formatDateKey(clinicDateKey(), DAY)}`],
                      columns: toExcelColumns(catalogCols),
                      rows: data.catalog,
                    }),
                  ]}
                />
              </div>
            </div>
            <DocumentKpis items={kpis} />
            {body}
            <ItemCostDialog open={registering} catalog={data.catalog} onClose={() => setRegistering(false)} />
          </div>
        )
      }}
    </QueryState>
  )
}

function ItemCostDialog({ open, catalog, onClose }: { open: boolean; catalog: CostCatalogRow[]; onClose: () => void }) {
  const toast = useToast()
  const today = clinicDateKey()
  const [itemId, setItemId] = useState('')
  const [costKind, setCostKind] = useState<'fabricacion' | 'adquisicion'>('fabricacion')
  const [unitCost, setUnitCost] = useState('')
  const [wholesale, setWholesale] = useState('')
  const [validFrom, setValidFrom] = useState(today)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const history = useItemCosts(open && itemId ? itemId : null)
  const save = useCommerceAction((g, v: Parameters<typeof g.operations.saveItemCost>[0]) =>
    g.operations.saveItemCost(v),
  )
  const close = () => {
    setItemId('')
    setUnitCost('')
    setWholesale('')
    setNotes('')
    setValidFrom(today)
    setError(null)
    onClose()
  }
  const submit = () => {
    setError(null)
    const cost = parseMoney(unitCost)
    const whole = wholesale.trim() ? parseMoney(wholesale) : null
    if (!itemId) return setError('Elija el producto.')
    if (cost === null) return setError('Escriba el costo unitario.')
    if (wholesale.trim() && whole === null) return setError('Revise el precio mayorista.')
    if (validFrom < today) return setError('La vigencia debe comenzar hoy o en una fecha futura.')
    save.mutate(
      { itemId, costKind, unitCost: cost, wholesalePrice: whole, validFrom, notes: notes.trim() || null },
      {
        onSuccess: () => {
          toast.success('Costo registrado', 'Se conserva el historial anterior.')
          close()
        },
        onError: (e) => setError(toAppError(e).message),
      },
    )
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      size="md"
      title="Registrar costo de referencia"
      description="Cada cambio se guarda como nueva vigencia; los anteriores quedan en el historial."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="accent" loading={save.isPending} onClick={submit}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Producto"
          required
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          containerClassName="sm:col-span-2"
        >
          <option value="">Elija…</option>
          {catalog.map((c) => (
            <option key={c.itemId} value={c.itemId}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Origen del costo"
          value={costKind}
          onChange={(e) => setCostKind(e.target.value as 'fabricacion' | 'adquisicion')}
        >
          <option value="fabricacion">Fabricación propia</option>
          <option value="adquisicion">Compra a proveedor</option>
        </SelectField>
        <InputField
          label="Vigente desde"
          type="date"
          min={today}
          value={validFrom}
          onChange={(e) => setValidFrom(e.target.value)}
        />
        <InputField
          label="Costo unitario (C$)"
          required
          inputMode="decimal"
          value={unitCost}
          onChange={(e) => setUnitCost(e.target.value)}
        />
        <InputField
          label="Precio mayorista (C$)"
          inputMode="decimal"
          value={wholesale}
          onChange={(e) => setWholesale(e.target.value)}
          hint="Opcional."
        />
        <InputField
          label="Nota"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          containerClassName="sm:col-span-2"
        />
        {itemId && (history.data?.length ?? 0) > 0 && (
          <div className="text-xs text-ink-600 sm:col-span-2">
            <p className="font-medium text-ink-800">Historial</p>
            <ul>
              {history.data!.map((h) => (
                <li key={h.id}>
                  Desde {formatDateKey(h.validFrom, DAY)}: {formatCurrency(h.unitCost)} ({KIND_LABEL[h.costKind]})
                  {h.wholesalePrice ? ` · mayorista ${formatCurrency(h.wholesalePrice)}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700 sm:col-span-2">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
