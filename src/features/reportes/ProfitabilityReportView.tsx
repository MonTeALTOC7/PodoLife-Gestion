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
import type {
  CostCatalogRow,
  ProfitabilityProduct,
  ProfitabilityService,
  ProfitabilitySummary,
} from '@/types/operations'
import { parseMoney } from '../operacion/money'
import { ReportActions } from './ReportActions'
import { periodLabel, toExcelColumns, type ReportColumn } from './report-format'
import { ReportTable } from './ReportTable'

const DAY = { day: 'numeric', month: 'short', year: 'numeric' } as const
const KIND_LABEL = { fabricacion: 'Fabricación', adquisicion: 'Adquisición' } as const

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
  { header: 'Producto', value: (r) => r.name + (r.isManufactured ? ' (fabricación propia)' : ''), width: 30 },
  { header: 'Precio venta', value: (r) => r.currentPrice, type: 'money' },
  { header: 'Costo fabricación', value: (r) => r.manufacturingCost, type: 'money' },
  { header: 'Costo adquisición', value: (r) => r.acquisitionCost, type: 'money' },
  { header: 'Mayorista', value: (r) => r.wholesalePrice, type: 'money' },
  {
    header: 'Margen ref.',
    value: (r) => pct(diff(r.currentPrice, r.referenceCost), r.currentPrice),
    width: 10,
  },
  { header: 'Existencia', value: (r) => (r.stockQuantity === null ? null : Number(r.stockQuantity)), type: 'number' },
  { header: 'Costo promedio real', value: (r) => r.stockAvgCost, type: 'money' },
]

interface SummaryRow {
  concept: string
  amount: string | null
  note: string
}

const summaryCols: ReportColumn<SummaryRow>[] = [
  { header: 'Concepto', value: (r) => r.concept, width: 34 },
  { header: 'Importe', value: (r) => r.amount, type: 'money' },
  { header: 'Observación', value: (r) => r.note, width: 44 },
]

const INCOMPLETE = 'Incompleto: hay ventas o consumos sin costo reconocido.'

/** Filas del resumen: cada indicador por separado y sin presentar ganancias incompletas como reales. */
function summaryRows(t: ProfitabilitySummary): SummaryRow[] {
  return [
    { concept: 'Venta neta', amount: t.salesNet, note: `Productos ${t.productsNet} · servicios ${t.servicesNet}` },
    {
      concept: 'Costo de inventario',
      amount: t.inventoryCost,
      note: `Productos vendidos ${t.productsCost} · insumos consumidos ${t.suppliesCost} (costo promedio real)`,
    },
    {
      concept: 'Margen comercial',
      amount: t.commercialMargin,
      note: t.complete ? 'Venta neta − costo de inventario' : INCOMPLETE,
    },
    { concept: 'Comisiones del personal', amount: t.commissions, note: 'Devengadas en las ventas del período' },
    {
      concept: 'Contribución',
      amount: t.contribution,
      note: t.complete ? 'Margen comercial − comisiones' : INCOMPLETE,
    },
    { concept: 'Gastos del período', amount: t.expenses, note: 'Registrados, sin retenciones enteradas' },
    { concept: 'Salarios del período', amount: t.salaries, note: 'Ordinario, extras y bonos de planillas aprobadas' },
    {
      concept: 'Resultado final',
      amount: t.finalResult,
      note: t.complete ? 'Contribución − gastos − salarios' : INCOMPLETE,
    },
    ...(t.complete
      ? []
      : [
          {
            concept: 'Margen parcial (solo con costo)',
            amount: t.knownMargin,
            note: `Excluye C$ ${t.netWithoutCost} vendidos sin costo; no es una ganancia real.`,
          },
        ]),
  ]
}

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
        const t = data.summary
        const withoutCost = t.linesWithoutCost + t.suppliesWithoutCost
        const pending = (v: string | null) => (v === null ? 'Incompleto' : formatCurrency(v))
        const kpis = [
          { label: 'Venta neta', value: formatCurrency(t.salesNet) },
          { label: 'Costo de inventario', value: formatCurrency(t.inventoryCost) },
          {
            label: 'Margen comercial',
            value: pending(t.commercialMargin),
            hint: t.complete ? undefined : `Parcial con costo: ${formatCurrency(t.knownMargin)}`,
          },
          { label: 'Comisiones', value: formatCurrency(t.commissions) },
          { label: 'Contribución', value: pending(t.contribution) },
          { label: 'Resultado final', value: pending(t.finalResult), strong: true },
        ]
        const productsComplete = data.products.every((p) => p.linesWithoutCost === 0)
        const body = (
          <>
            {withoutCost > 0 && (
              <Alert tone="warning" title="Rentabilidad incompleta">
                {t.linesWithoutCost > 0 &&
                  `${t.linesWithoutCost} línea(s) de venta (${formatCurrency(t.netWithoutCost)}) no tienen costo reconocido en inventario. `}
                {t.suppliesWithoutCost > 0 && `${t.suppliesWithoutCost} consumo(s) de insumos no tienen costo. `}
                Margen comercial, contribución y resultado final no se presentan como ganancia real hasta registrar esos
                costos.
              </Alert>
            )}
            <ReportTable
              caption="Resumen del período"
              columns={summaryCols}
              rows={summaryRows(t)}
              getKey={(r) => r.concept}
            />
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
                      Number(t.productsCost),
                      productsComplete ? sum(data.products, 'margin') : null,
                      sum(data.products, 'commissions'),
                      productsComplete ? sum(data.products, 'contribution') : null,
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
              caption="Costos y precios de referencia (al cierre del período)"
              columns={catalogCols}
              rows={data.catalog}
              getKey={(r) => r.itemId}
              empty="No hay productos activos."
            />
            <p className="text-xs text-ink-600">
              El margen comercial usa el costo real de inventario (promedio ponderado) de cada venta y de los insumos
              consumidos. Los costos de fabricación y de adquisición son de referencia, cada uno con su propia vigencia:
              sirven para revisar precios y no cambian el costo promedio real. Las participaciones de fabricación no son
              comisiones del personal y no se incluyen aquí.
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
                      <DocumentKpis items={kpis} columns={3} />
                      {body}
                    </>
                  )}
                  sheets={() => [
                    sheet({
                      name: 'Resumen',
                      title: head('Resumen de rentabilidad'),
                      columns: toExcelColumns(summaryCols),
                      rows: summaryRows(t),
                    }),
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
            <DocumentKpis items={kpis} columns={3} />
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
  const [classification, setClassification] = useState<'' | 'fabricacion' | 'adquisicion'>('')
  const [error, setError] = useState<string | null>(null)
  const current = catalog.find((c) => c.itemId === itemId)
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
    setClassification('')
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
      {
        itemId,
        costKind,
        unitCost: cost,
        wholesalePrice: whole,
        validFrom,
        notes: notes.trim() || null,
        isManufactured: classification === '' ? null : classification === 'fabricacion',
      },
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
        <SelectField
          label="Clasificación del producto"
          value={classification}
          onChange={(e) => setClassification(e.target.value as '' | 'fabricacion' | 'adquisicion')}
          hint="Se guarda junto con el costo: ambos o ninguno."
        >
          <option value="">
            Sin cambios{current ? ` (${current.isManufactured ? 'fabricación propia' : 'comprado'})` : ''}
          </option>
          <option value="fabricacion">Fabricación propia</option>
          <option value="adquisicion">Comprado a proveedor</option>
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
        {current && (
          <p className="text-xs text-ink-600 sm:col-span-2">
            Vigentes: fabricación {current.manufacturingCost ? formatCurrency(current.manufacturingCost) : '—'} ·
            adquisición {current.acquisitionCost ? formatCurrency(current.acquisitionCost) : '—'} · costo promedio real
            del inventario {current.stockAvgCost ? formatCurrency(current.stockAvgCost) : '—'}
          </p>
        )}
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
