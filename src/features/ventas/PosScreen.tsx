import {
  CalendarCheck,
  Minus,
  RefreshCw,
  Package,
  Plus,
  Scissors,
  SplitSquareHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Kbd } from '@/components/ui/Kbd'
import { SearchInput } from '@/components/ui/SearchInput'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { TableSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import {
  useAppointment,
  useAppointmentSaleId,
  useAppointments,
  useCashSessions,
  useCommerceAction,
  useItems,
  usePaymentMethods,
  useSales,
  useServices,
  useStaff,
  useStock,
  useVersions,
} from '@/data/queries'
import { cn } from '@/lib/cn'
import { clinicInstant, clinicParts, clinicTime } from '@/lib/clinic-time'
import { addDays, clinicDateKey, formatCurrency, formatDateKey, normalizeSearch } from '@/lib/format'
import type { Appointment, PaymentMethod, SaleInput } from '@/types/domain'
import { STATUS_LABELS } from '@/features/agenda/availability'
import {
  CHARGEABLE_STATUSES,
  resolveAppointmentCharge,
  tariffOn,
  type AppointmentChargeResolution,
  type AttentionTariff,
} from './appointmentCharge'
import {
  buildSaleInput,
  cartProblems,
  computeTotals,
  discountCents,
  effectivePayments,
  fromCents,
  lineGrossCents,
  saleFingerprint,
  toCents,
  type CartLine,
  type CartPayment,
  type DiscountMode,
} from './cart'
import { PatientPicker, type SelectedPatient } from './PatientPicker'
import { useSalePoint } from './useSalePoint'

type CatalogFilter = 'todo' | 'servicio' | 'producto'

interface CatalogEntry {
  kind: 'servicio' | 'producto'
  id: string
  name: string
  detail: string | null
  priceCents: number | null
  /** Solo productos: existencia disponible en el almacén de venta (null = sin conteo). */
  available: number | null
  staffIds: string[]
}

const FILTERS = [
  { value: 'todo', label: 'Todo' },
  { value: 'servicio', label: 'Servicios' },
  { value: 'producto', label: 'Productos' },
] as const

let keySeq = 0
const nextKey = () => `k${++keySeq}`

const money = (cents: number) => formatCurrency(fromCents(cents))

const smallInput =
  'h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm focus:border-teal-500 focus:ring-3 focus:ring-teal-500/20 focus:outline-none'

function newPayment(method: PaymentMethod | undefined): CartPayment {
  return { key: nextKey(), methodId: method?.id ?? '', amountCents: 0, tenderedCents: null, reference: '' }
}

/** Punto de venta en una sola pantalla: elegir, identificar, cobrar y emitir el comprobante. */
export function PosScreen({
  onSold,
  appointmentToCharge = null,
  onAppointmentLoaded,
  onAppointmentDismiss,
}: {
  onSold: (saleId: string) => void
  /** Cita de hoy que llega desde la agenda o el Inicio (`/ventas?cita=…`). */
  appointmentToCharge?: string | null
  /** Se llama solo cuando la cita quedó cargada en el carrito. */
  onAppointmentLoaded?: () => void
  /** Se llama cuando el usuario descarta el aviso de una cita que no se pudo cargar. */
  onAppointmentDismiss?: () => void
}) {
  const toast = useToast()
  const point = useSalePoint()
  const services = useServices()
  const items = useItems()
  const staff = useStaff()
  const methods = usePaymentMethods()
  const stock = useStock()
  const today = clinicDateKey()
  const appointments = useAppointments({
    from: clinicInstant(today, '00:00'),
    to: clinicInstant(addDays(today, 1), '00:00'),
  })
  const todaySales = useSales({ from: today, to: today, status: 'confirmada' })
  // Cita pedida desde la agenda, el Inicio o el comprobante: puede ser de hoy o una atención
  // finalizada de un día anterior. Se consulta por id, con su venta confirmada (si la tiene).
  const chargeAppointment = useAppointment(appointmentToCharge)
  const chargeSale = useAppointmentSaleId(appointmentToCharge)
  const [loadedAppointment, setLoadedAppointment] = useState<Appointment | null>(null)
  // Atención de un día anterior: el importe sugerido es la tarifa vigente en la fecha de la atención,
  // tomada del historial de vigencias del servicio (las pasadas son inmutables en la base de datos).
  const chargeDay = chargeAppointment.data ? clinicParts(chargeAppointment.data.startsAt).dateKey : null
  const pastServiceId = chargeDay && chargeDay < today ? (chargeAppointment.data?.serviceId ?? null) : null
  const tariffVersions = useVersions('service', pastServiceId)
  const [attentionTariff, setAttentionTariff] = useState<{
    appointmentId: string
    serviceId: string
    tariff: AttentionTariff
  } | null>(null)
  const [priceReviewed, setPriceReviewed] = useState(false)

  const [filter, setFilter] = useState<CatalogFilter>('todo')
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState<CartLine[]>([])
  const [patient, setPatient] = useState<SelectedPatient | null>(null)
  const [customerName, setCustomerName] = useState('')
  const [appointmentId, setAppointmentId] = useState<string | null>(null)
  const [attendant, setAttendant] = useState<string>('')
  const [discountMode, setDiscountMode] = useState<DiscountMode>('monto')
  const [discountValue, setDiscountValue] = useState('')
  const [discountReason, setDiscountReason] = useState('')
  const [paymentState, setPaymentState] = useState<CartPayment[]>([])
  const [showProblems, setShowProblems] = useState(false)
  const [tenderedText, setTenderedText] = useState('')
  const searchRef = useRef<HTMLDivElement>(null)
  const lastRequest = useRef<{ fingerprint: string; requestId: string } | null>(null)

  const activeMethods = useMemo(
    () => (methods.data ?? []).filter((m) => m.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    [methods.data],
  )
  const methodById = useMemo(() => new Map(activeMethods.map((m) => [m.id, m])), [activeMethods])
  const activeStaff = useMemo(() => (staff.data ?? []).filter((s) => s.isActive), [staff.data])
  const technicians = useMemo(() => activeStaff.filter((s) => s.isTechnician), [activeStaff])

  // Medio de pago inicial: el primero configurado (normalmente efectivo).
  const defaultPayments = useMemo<CartPayment[]>(
    () => (activeMethods[0] ? [{ ...newPayment(activeMethods[0]), key: 'inicial' }] : []),
    [activeMethods],
  )
  const payments = paymentState.length > 0 ? paymentState : defaultPayments
  const cashSessions = useCashSessions()
  // Mientras carga no se bloquea: la base de datos valida de todos modos.
  const cashClosed =
    cashSessions.isSuccess && !cashSessions.data.some((x) => x.status === 'abierta' && x.branchId === point.branch?.id)
  const setPayments = (update: (ps: CartPayment[]) => CartPayment[]) => setPaymentState(update(payments))

  const stockByItem = useMemo(() => {
    const map = new Map<string, number | null>()
    for (const r of stock.data ?? []) {
      if (r.warehouseId !== point.warehouse?.id) continue
      map.set(r.itemId, r.counted ? Number(r.quantity) : null)
    }
    return map
  }, [stock.data, point.warehouse?.id])

  const catalog = useMemo<CatalogEntry[]>(() => {
    const entries: CatalogEntry[] = []
    for (const s of services.data ?? []) {
      if (!s.isActive) continue
      entries.push({
        kind: 'servicio',
        id: s.id,
        name: s.name,
        detail: s.categoryName,
        priceCents: toCents(s.currentPrice),
        available: null,
        staffIds: s.staffIds,
      })
    }
    for (const i of items.data ?? []) {
      if (!i.isActive || i.kind !== 'producto') continue
      entries.push({
        kind: 'producto',
        id: i.id,
        name: i.name,
        detail: i.sku,
        priceCents: toCents(i.currentPrice),
        available: stockByItem.get(i.id) ?? null,
        staffIds: [],
      })
    }
    return entries
  }, [services.data, items.data, stockByItem])

  const visible = useMemo(() => {
    const q = normalizeSearch(search)
    return catalog
      .filter(
        (e) =>
          (filter === 'todo' || e.kind === filter) &&
          (!q || normalizeSearch(`${e.name} ${e.detail ?? ''}`).includes(q)),
      )
      .sort((a, b) => a.kind.localeCompare(b.kind) * -1 || a.name.localeCompare(b.name))
  }, [catalog, filter, search])

  const pendingAppointments = useMemo(() => {
    const charged = new Set((todaySales.data ?? []).map((s) => s.appointmentId).filter(Boolean))
    return (appointments.data ?? [])
      .filter((a) => CHARGEABLE_STATUSES.has(a.status) && !charged.has(a.id) && a.id !== appointmentId)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  }, [appointments.data, todaySales.data, appointmentId])

  const totals = useMemo(() => {
    const subtotal = lines.reduce((a, l) => a + lineGrossCents(l), 0)
    const d = discountCents(discountMode, discountValue, subtotal)
    return computeTotals(lines, d ?? 0)
  }, [lines, discountMode, discountValue])
  const discountInvalid = discountCents(discountMode, discountValue, totals.subtotalCents) === null

  const ctx = {
    lines,
    payments,
    totals,
    discountReason,
    requiresReference: (id: string) => methodById.get(id)?.requiresReference ?? false,
    isCash: (id: string) => methodById.get(id)?.kind === 'efectivo',
  }
  // Tarifa de la atención ligada (solo mientras la venta sigue ligada a esa atención).
  const tariffInfo = attentionTariff && attentionTariff.appointmentId === appointmentId ? attentionTariff : null
  const unverifiedTariff =
    tariffInfo?.tariff.kind === 'sin-historial' &&
    !priceReviewed &&
    lines.some((l) => l.kind === 'servicio' && l.refId === tariffInfo.serviceId)
      ? tariffInfo.tariff
      : null
  const problems = [
    ...(discountInvalid ? ['El descuento no es válido.'] : []),
    ...(lines.some((l) => l.kind === 'producto') && !point.warehouse
      ? ['No hay un almacén activo para vender productos.']
      : []),
    ...cartProblems(ctx),
    ...(unverifiedTariff
      ? [
          `Revise el precio de la atención del ${formatDateKey(unverifiedTariff.date, { day: 'numeric', month: 'short' })}: no hay tarifa registrada para ese día.`,
        ]
      : []),
    ...(cashClosed && payments.some((p) => ctx.isCash(p.methodId))
      ? ['La caja está cerrada: ábrala en Caja para cobrar en efectivo, o use otro medio de pago.']
      : []),
  ]
  const confirm = useCommerceAction((g, input: SaleInput) => g.commerce.confirmSale(input))

  const defaultStaffFor = (entry: { kind: 'servicio' | 'producto'; staffIds: string[] }) => {
    if (!attendant) return null
    if (entry.kind === 'producto') return attendant
    const tech = technicians.find((t) => t.id === attendant)
    if (!tech) return null
    return entry.staffIds.length === 0 || entry.staffIds.includes(attendant) ? attendant : null
  }

  const add = (entry: CatalogEntry, staffId?: string | null, priceCents?: number | null) => {
    if (entry.kind === 'producto') {
      const inCart = lines.filter((l) => l.refId === entry.id).reduce((a, l) => a + l.quantity, 0)
      if (entry.available === null || entry.available - inCart < 1) {
        toast.error(
          'Sin existencia disponible',
          `«${entry.name}» no tiene unidades en ${point.warehouse?.name ?? 'el almacén'}.`,
        )
        return
      }
      const existing = lines.find((l) => l.kind === 'producto' && l.refId === entry.id)
      if (existing) {
        setLines((ls) => ls.map((l) => (l.key === existing.key ? { ...l, quantity: l.quantity + 1 } : l)))
        return
      }
    }
    setLines((ls) => [
      ...ls,
      {
        key: nextKey(),
        kind: entry.kind,
        refId: entry.id,
        name: entry.name,
        quantity: 1,
        unitPriceCents: priceCents !== undefined ? priceCents : entry.priceCents,
        catalogPriceCents: entry.priceCents,
        staffId: staffId !== undefined ? staffId : defaultStaffFor(entry),
      },
    ])
  }

  const loadAppointment = (a: Appointment, tariff?: AttentionTariff) => {
    setAppointmentId(a.id)
    setLoadedAppointment(a)
    setPatient({ id: a.patientId, name: a.patientName, code: a.patientCode })
    setCustomerName('')
    if (!attendant) setAttendant(a.staffId)
    const entry = catalog.find((e) => e.kind === 'servicio' && e.id === a.serviceId)
    // Tarifa histórica disponible: es el importe sugerido (editable). Sin ella, se sugiere la de hoy
    // y se pide revisar el precio antes de cobrar.
    const suggested = tariff?.kind === 'historica' ? toCents(tariff.price) : undefined
    if (entry && !lines.some((l) => l.kind === 'servicio' && l.refId === a.serviceId)) add(entry, a.staffId, suggested)
    setAttentionTariff(tariff ? { appointmentId: a.id, serviceId: a.serviceId, tariff } : null)
    setPriceReviewed(false)
  }

  // Cobro desde la cita (`/ventas?cita=…`). Primero se confirma, con datos ya cargados, que la cita
  // existe, es cobrable por fecha y estado (hoy, o finalizada de un día anterior), no tiene venta y
  // su servicio sigue activo; luego se carga en el
  // carrito (en un efecto, no durante el renderizado) y solo cuando el carrito la refleja se avisa
  // a la página para que quite el parámetro de la dirección.
  // Una cita que no existe (o un id mal formado) responde «no encontrada»: no es un fallo de conexión.
  const missing =
    chargeAppointment.isError && ['not_found', 'invalid'].includes(toAppError(chargeAppointment.error).kind)
  const chargeQueries = [chargeAppointment, chargeSale, services, ...(pastServiceId ? [tariffVersions] : [])]
  const chargeQueryFailed = appointmentToCharge !== null && !missing && chargeQueries.some((q) => q.isError)
  const chargeReady =
    appointmentToCharge !== null &&
    (missing || (chargeAppointment.isSuccess && chargeSale.isSuccess)) &&
    services.isSuccess &&
    (!pastServiceId || tariffVersions.isSuccess)
  const chargeResolution = useMemo<AppointmentChargeResolution | null>(() => {
    if (!chargeReady || !appointmentToCharge) return null
    const activeServices = new Set(catalog.filter((e) => e.kind === 'servicio').map((e) => e.id))
    return resolveAppointmentCharge(
      missing ? null : (chargeAppointment.data ?? null),
      today,
      chargeSale.data != null,
      activeServices,
    )
  }, [chargeReady, appointmentToCharge, missing, chargeAppointment.data, chargeSale.data, today, catalog])
  const attempted = useRef<string | null>(null)
  useEffect(() => {
    if (chargeResolution?.kind !== 'lista' || attempted.current === appointmentToCharge) return
    attempted.current = appointmentToCharge
    loadAppointment(
      chargeResolution.appointment,
      pastServiceId && chargeDay && tariffVersions.data ? tariffOn(tariffVersions.data, chargeDay) : undefined,
    )
    // loadAppointment cambia con cada renderizado; el intento se controla con `attempted`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chargeResolution, appointmentToCharge])
  const chargeLoaded =
    chargeResolution?.kind === 'lista' &&
    appointmentId === chargeResolution.appointment.id &&
    lines.some((l) => l.kind === 'servicio' && l.refId === chargeResolution.appointment.serviceId)
  useEffect(() => {
    if (chargeLoaded) onAppointmentLoaded?.()
  }, [chargeLoaded, onAppointmentLoaded])

  const updateLine = (key: string, patch: Partial<CartLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const changeAttendant = (id: string) => {
    setAttendant(id)
    // Las líneas sin responsable toman a la persona que atiende.
    setLines((ls) =>
      ls.map((l) => {
        if (l.staffId) return l
        const entry = catalog.find((e) => e.kind === l.kind && e.id === l.refId)
        if (l.kind === 'producto') return { ...l, staffId: id || null }
        const ok = technicians.some((t) => t.id === id) && (!entry?.staffIds.length || entry.staffIds.includes(id))
        return ok ? { ...l, staffId: id } : l
      }),
    )
  }

  const reset = () => {
    setLines([])
    setPatient(null)
    setCustomerName('')
    setAppointmentId(null)
    setAttentionTariff(null)
    setPriceReviewed(false)
    setDiscountValue('')
    setDiscountReason('')
    setPaymentState([])
    setShowProblems(false)
    setTenderedText('')
    setSearch('')
    lastRequest.current = null
  }

  const charge = () => {
    if (confirm.isPending) return
    if (problems.length > 0 || !point.branch) {
      setShowProblems(true)
      return
    }
    const draft = buildSaleInput({
      ...ctx,
      requestId: '',
      branchId: point.branch.id,
      warehouseId: point.warehouse?.id ?? null,
      patientId: patient?.id ?? null,
      appointmentId,
      customerName,
    })
    // Un reintento del mismo cobro conserva su identificador: nunca se registra dos veces.
    const fingerprint = saleFingerprint(draft)
    if (lastRequest.current?.fingerprint !== fingerprint)
      lastRequest.current = { fingerprint, requestId: crypto.randomUUID() }
    const input = { ...draft, requestId: lastRequest.current.requestId }
    confirm.mutate(input, {
      onSuccess: (id) => {
        reset()
        onSold(id)
      },
      onError: (e) => {
        const err = toAppError(e)
        toast.error('No se registró la venta', err.message)
      },
    })
  }

  // Atajos: F2 buscar, F9 cobrar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault()
        searchRef.current?.querySelector('input')?.focus()
      } else if (e.key === 'F9') {
        e.preventDefault()
        document.getElementById('pos-cobrar')?.click()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const units = lines.reduce((a, l) => a + l.quantity, 0)
  const loading = services.isPending || items.isPending || methods.isPending || point.isPending
  const paymentList = effectivePayments(payments, totals.totalCents)
  const split = payments.length > 1
  const assigned = payments.reduce((a, p) => a + p.amountCents, 0)
  const cashPayment = !split ? payments[0] : undefined
  const cashMethod = cashPayment && methodById.get(cashPayment.methodId)?.kind === 'efectivo'
  const change =
    cashPayment && cashMethod && cashPayment.tenderedCents !== null
      ? cashPayment.tenderedCents - totals.totalCents
      : null

  if (loading) return <TableSkeleton rows={8} />
  if (!point.branch)
    return (
      <Alert tone="warning" title="La clínica todavía no está configurada">
        Falta configurar la sede en Configuración para poder cobrar.
      </Alert>
    )

  const linkedAppointment =
    loadedAppointment?.id === appointmentId
      ? loadedAppointment
      : (appointments.data ?? []).find((a) => a.id === appointmentId)
  const linkedDay = linkedAppointment ? clinicParts(linkedAppointment.startsAt).dateKey : null

  const chargeNotice = appointmentToCharge ? (
    <AppointmentChargeNotice
      failed={chargeQueryFailed}
      error={chargeQueries.find((q) => q.isError)?.error}
      retrying={chargeQueries.some((q) => q.isError && q.isFetching)}
      onRetry={() => chargeQueries.forEach((q) => q.isError && q.refetch())}
      resolution={chargeResolution}
      onDismiss={onAppointmentDismiss}
    />
  ) : null

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)] lg:items-start">
      {chargeNotice && <div className="lg:col-span-2">{chargeNotice}</div>}
      {/* Catálogo */}
      <Card className="flex min-h-0 flex-col">
        <div className="flex flex-col gap-3 border-b border-line p-4">
          <div ref={searchRef} className="flex items-center gap-2">
            <SearchInput
              className="flex-1"
              label="Buscar servicio o producto"
              placeholder="Buscar servicio o producto…"
              value={search}
              onChange={setSearch}
            />
            <Kbd className="hidden md:inline-flex">F2</Kbd>
          </div>
          <SegmentedControl label="Mostrar" value={filter} onChange={setFilter} options={FILTERS} />
        </div>

        {pendingAppointments.length > 0 && (
          <div className="border-b border-line px-4 py-3">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-600">
              <CalendarCheck aria-hidden className="size-4 text-teal-700" />
              Citas de hoy por cobrar
            </p>
            <div className="flex flex-wrap gap-2">
              {pendingAppointments.slice(0, 8).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => loadAppointment(a)}
                  className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-left text-xs hover:border-teal-500 hover:bg-teal-50"
                >
                  <span className="font-semibold text-ink-900">{clinicTime(a.startsAt)}</span>{' '}
                  <span className="text-ink-800">{a.patientName}</span>
                  <span className="block text-ink-500">
                    {a.serviceName} · {a.staffName}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {visible.length === 0 ? (
          <EmptyState compact title="Sin coincidencias" description="Pruebe con otra palabra o cambie el filtro." />
        ) : (
          <ul
            className="grid max-h-[calc(100dvh-20rem)] min-h-64 grid-cols-1 gap-2 overflow-y-auto p-4 sm:grid-cols-2 xl:grid-cols-3"
            aria-label="Catálogo de venta"
          >
            {visible.map((e) => {
              const out = e.kind === 'producto' && (e.available === null || e.available <= 0)
              // El precio de un producto es el del catálogo: sin precio vigente no se puede vender.
              const unpriced = e.kind === 'producto' && e.priceCents === null
              const inCart = lines
                .filter((l) => l.kind === e.kind && l.refId === e.id)
                .reduce((a, l) => a + l.quantity, 0)
              return (
                <li key={`${e.kind}-${e.id}`}>
                  <button
                    type="button"
                    disabled={out || unpriced}
                    title={unpriced ? 'Defina el precio de venta en Inventario para poder venderlo' : undefined}
                    onClick={() => add(e)}
                    className={cn(
                      'relative flex h-full min-h-24 w-full flex-col gap-2 rounded-xl border bg-surface p-3 text-left shadow-sm transition-colors',
                      inCart > 0 ? 'border-teal-600 bg-teal-50/60' : 'border-line',
                      'hover:border-teal-500 hover:bg-teal-50/60 active:bg-teal-100/60 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-line disabled:hover:bg-surface',
                    )}
                  >
                    <span className="flex items-start gap-2.5">
                      <span
                        aria-hidden
                        className={cn(
                          'grid size-9 shrink-0 place-items-center rounded-lg',
                          e.kind === 'servicio' ? 'bg-teal-100 text-teal-800' : 'bg-amber-100 text-amber-800',
                        )}
                      >
                        {e.kind === 'servicio' ? <Scissors className="size-4" /> : <Package className="size-4" />}
                      </span>
                      <span className="min-w-0 text-sm leading-snug font-medium text-ink-900">{e.name}</span>
                    </span>
                    <span className="mt-auto flex items-end justify-between gap-2">
                      <span className="font-display text-base font-semibold text-ink-900 tabular-nums">
                        {e.priceCents === null ? (
                          <span className="font-sans text-xs font-medium text-amber-800">Precio a definir</span>
                        ) : (
                          money(e.priceCents)
                        )}
                      </span>
                      {e.kind === 'producto' && (
                        <span className={cn('text-xs', out ? 'font-medium text-rose-700' : 'text-ink-500')}>
                          {e.available === null ? 'Sin conteo' : out ? 'Agotado' : `Exist. ${e.available}`}
                        </span>
                      )}
                    </span>
                    {inCart > 0 && (
                      <span className="absolute -top-2 -right-2 rounded-full bg-teal-700 px-2 py-0.5 text-xs font-semibold text-white">
                        <span className="sr-only">En el cobro: </span>×{inCart}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {/* Detalle de cobro */}
      <Card id="detalle-cobro" className="flex scroll-mt-20 flex-col lg:sticky lg:top-20">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold text-ink-900">
            Detalle de cobro
            {units > 0 && (
              <span className="ml-2 text-sm font-normal text-ink-500">
                {units} {units === 1 ? 'artículo' : 'artículos'}
              </span>
            )}
          </h2>
          {lines.length > 0 && (
            <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={reset}>
              Limpiar
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-3 px-4 py-3">
          {(point.branches.length > 1 || point.warehouses.length > 1) && (
            <div className="grid grid-cols-2 gap-2">
              {point.branches.length > 1 && (
                <label className="flex flex-col gap-1 text-xs text-ink-600">
                  Sucursal
                  <select
                    className={smallInput}
                    value={point.branch.id}
                    onChange={(e) => point.setBranchId(e.target.value)}
                  >
                    {point.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {point.warehouses.length > 1 && (
                <label className="flex flex-col gap-1 text-xs text-ink-600">
                  Almacén
                  <select
                    className={smallInput}
                    value={point.warehouse?.id ?? ''}
                    onChange={(e) => point.setWarehouseId(e.target.value)}
                  >
                    {point.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <PatientPicker
            patient={patient}
            onPatient={(p) => {
              setPatient(p)
              if (!p) setAppointmentId(null)
            }}
            customerName={customerName}
            onCustomerName={setCustomerName}
          />
          {appointmentId && (
            <p className="flex items-center gap-1.5 text-xs text-teal-800">
              <CalendarCheck aria-hidden className="size-3.5" />{' '}
              {linkedDay && linkedDay !== today
                ? `Cobro de la atención del ${formatDateKey(linkedDay, { day: 'numeric', month: 'short' })}`
                : 'Cobro de la cita de hoy'}
              <button type="button" className="ml-auto underline" onClick={() => setAppointmentId(null)}>
                Desvincular
              </button>
            </p>
          )}

          <label className="flex flex-col gap-1 text-xs text-ink-600">
            Atendido por
            <select
              className={cn(smallInput, 'h-10')}
              value={attendant}
              onChange={(e) => changeAttendant(e.target.value)}
            >
              <option value="">— Elegir —</option>
              {technicians.length > 0 && (
                <optgroup label="Técnicos">
                  {technicians.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
                </optgroup>
              )}
              {activeStaff.some((s) => !s.isTechnician) && (
                <optgroup label="Otro personal">
                  {activeStaff
                    .filter((s) => !s.isTechnician)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </label>
        </div>

        {/* Líneas */}
        {lines.length === 0 ? (
          <p className="border-y border-line bg-ink-50/50 px-4 py-6 text-center text-sm text-ink-500">
            Toque un servicio o producto para agregarlo.
          </p>
        ) : (
          <ul className="divide-y divide-line border-y border-line" aria-label="Artículos de la venta">
            {lines.map((l) => {
              const entry = catalog.find((e) => e.kind === l.kind && e.id === l.refId)
              const lineStaff =
                l.kind === 'servicio'
                  ? technicians.filter((t) => !entry?.staffIds.length || entry.staffIds.includes(t.id))
                  : activeStaff
              return (
                <li key={l.key} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-sm font-medium text-ink-900">{l.name}</p>
                    <IconButton
                      label={`Quitar ${l.name}`}
                      size="sm"
                      onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    >
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center rounded-lg border border-line-strong">
                      <button
                        type="button"
                        aria-label={`Restar uno a ${l.name}`}
                        className="grid size-8 place-items-center text-ink-600 hover:bg-ink-50 disabled:opacity-40"
                        disabled={l.quantity <= 1}
                        onClick={() => updateLine(l.key, { quantity: l.quantity - 1 })}
                      >
                        <Minus className="size-3.5" />
                      </button>
                      <span className="w-8 text-center text-sm tabular-nums" aria-label="Cantidad">
                        {l.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Sumar uno a ${l.name}`}
                        className="grid size-8 place-items-center text-ink-600 hover:bg-ink-50 disabled:opacity-40"
                        disabled={l.kind === 'producto' && entry?.available != null && l.quantity >= entry.available}
                        onClick={() => updateLine(l.key, { quantity: l.quantity + 1 })}
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                    {l.kind === 'servicio' ? (
                      <label className="flex items-center gap-1 text-xs text-ink-600">
                        C$
                        <input
                          aria-label={`Precio de ${l.name}`}
                          inputMode="decimal"
                          className={cn(
                            smallInput,
                            'w-24 text-right tabular-nums',
                            l.unitPriceCents === null && 'border-amber-500',
                          )}
                          defaultValue={l.unitPriceCents === null ? '' : fromCents(l.unitPriceCents).toFixed(2)}
                          placeholder="Precio"
                          onChange={(e) => updateLine(l.key, { unitPriceCents: toCents(e.target.value) })}
                        />
                      </label>
                    ) : (
                      <span className="text-xs text-ink-500 tabular-nums">{money(l.unitPriceCents ?? 0)} c/u</span>
                    )}
                    <span className="ml-auto text-sm font-semibold text-ink-900 tabular-nums">
                      {money(lineGrossCents(l))}
                    </span>
                  </div>
                  <select
                    aria-label={l.kind === 'servicio' ? `Técnico de ${l.name}` : `Vendedor de ${l.name}`}
                    className={cn(smallInput, 'h-8 text-xs', l.kind === 'servicio' && !l.staffId && 'border-amber-500')}
                    value={l.staffId ?? ''}
                    onChange={(e) => updateLine(l.key, { staffId: e.target.value || null })}
                  >
                    <option value="">{l.kind === 'servicio' ? 'Técnico: elegir…' : 'Vendedor: ninguno'}</option>
                    {lineStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {l.kind === 'servicio' ? 'Técnico: ' : 'Vendedor: '}
                        {s.fullName}
                      </option>
                    ))}
                  </select>
                  {l.kind === 'servicio' && tariffInfo && l.refId === tariffInfo.serviceId ? (
                    <AttentionTariffNote
                      tariff={tariffInfo.tariff}
                      todayCents={l.catalogPriceCents}
                      unitCents={l.unitPriceCents}
                    />
                  ) : (
                    l.kind === 'servicio' &&
                    l.catalogPriceCents !== null &&
                    l.unitPriceCents !== null &&
                    l.unitPriceCents !== l.catalogPriceCents && (
                      <p className="text-xs text-amber-800">Tarifa vigente {money(l.catalogPriceCents)}</p>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {/* Totales y pago */}
        <div className="flex flex-col gap-3 px-4 py-3">
          {tariffInfo?.tariff.kind === 'sin-historial' &&
            lines.some((l) => l.kind === 'servicio' && l.refId === tariffInfo.serviceId) && (
              <Alert tone="warning" title="Sin tarifa registrada para la fecha de la atención">
                <span data-testid="tarifa-sin-historial">
                  No hay una tarifa del servicio vigente el{' '}
                  {formatDateKey(tariffInfo.tariff.date, { day: 'numeric', month: 'long', year: 'numeric' })}. Se
                  sugiere la tarifa de hoy: confirme el precio con la clínica antes de cobrar.
                </span>
                <label className="mt-2 flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    className="size-4 accent-teal-700"
                    checked={priceReviewed}
                    onChange={(e) => setPriceReviewed(e.target.checked)}
                  />
                  Revisé el precio de esta atención
                </label>
              </Alert>
            )}
          {lines.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm text-ink-700">Descuento</span>
                <SegmentedControl
                  label="Tipo de descuento"
                  value={discountMode}
                  onChange={setDiscountMode}
                  options={[
                    { value: 'monto', label: 'C$' },
                    { value: 'porcentaje', label: '%' },
                  ]}
                />
                <input
                  aria-label="Descuento"
                  inputMode="decimal"
                  className={cn(
                    smallInput,
                    'ml-auto w-24 text-right tabular-nums',
                    discountInvalid && 'border-rose-700',
                  )}
                  value={discountValue}
                  placeholder="0"
                  onChange={(e) => setDiscountValue(e.target.value)}
                />
              </div>
              {totals.discountCents > 0 && (
                <input
                  aria-label="Motivo del descuento"
                  className={cn(smallInput, 'w-full')}
                  placeholder="Motivo del descuento (obligatorio)"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                />
              )}
            </div>
          )}

          <dl className="grid grid-cols-[1fr_auto] items-baseline gap-y-1 rounded-xl bg-teal-50 px-3 py-2.5 text-sm tabular-nums">
            <dt className="text-ink-700">Subtotal</dt>
            <dd className="text-right">{money(totals.subtotalCents)}</dd>
            {totals.discountCents > 0 && (
              <>
                <dt className="text-ink-700">Descuento</dt>
                <dd className="text-right">−{money(totals.discountCents)}</dd>
              </>
            )}
            <dt className="text-base font-bold text-ink-900">Total</dt>
            <dd className="text-right font-display text-2xl font-bold text-teal-800" data-testid="pos-total">
              {money(totals.totalCents)}
            </dd>
          </dl>

          {lines.length > 0 && totals.totalCents > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium text-ink-800">Forma de pago</legend>
              {payments.map((p, index) => {
                const method = methodById.get(p.methodId)
                return (
                  <div key={p.key} className="flex flex-col gap-2 rounded-lg border border-line p-2">
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Medio de pago ${index + 1}`}>
                      {activeMethods.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          role="radio"
                          aria-checked={m.id === p.methodId}
                          onClick={() => {
                            if (!split) setTenderedText('')
                            setPayments((ps) =>
                              ps.map((x) =>
                                x.key === p.key ? { ...x, methodId: m.id, tenderedCents: null, reference: '' } : x,
                              ),
                            )
                          }}
                          className={cn(
                            'h-9 rounded-lg border px-3 text-sm font-medium transition-colors',
                            m.id === p.methodId
                              ? 'border-teal-700 bg-teal-700 text-white'
                              : 'border-line-strong bg-surface text-ink-800 hover:bg-ink-50',
                          )}
                        >
                          {m.name}
                        </button>
                      ))}
                      {split && (
                        <IconButton
                          label="Quitar este pago"
                          size="sm"
                          className="ml-auto"
                          onClick={() => setPayments((ps) => ps.filter((x) => x.key !== p.key))}
                        >
                          <X className="size-4" />
                        </IconButton>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {split && (
                        <label className="flex items-center gap-1 text-xs text-ink-600">
                          Monto C$
                          <input
                            inputMode="decimal"
                            aria-label={`Monto del pago ${index + 1}`}
                            className={cn(smallInput, 'w-24 text-right tabular-nums')}
                            defaultValue={p.amountCents ? fromCents(p.amountCents).toFixed(2) : ''}
                            onChange={(e) =>
                              setPayments((ps) =>
                                ps.map((x) =>
                                  x.key === p.key ? { ...x, amountCents: toCents(e.target.value) ?? 0 } : x,
                                ),
                              )
                            }
                          />
                        </label>
                      )}
                      {!split && method?.kind === 'efectivo' && (
                        <label className="flex items-center gap-1 text-xs text-ink-600">
                          Recibido C$
                          <input
                            inputMode="decimal"
                            aria-label="Efectivo recibido"
                            className={cn(smallInput, 'w-24 text-right tabular-nums')}
                            placeholder={fromCents(totals.totalCents).toFixed(2)}
                            value={tenderedText}
                            onChange={(e) => {
                              setTenderedText(e.target.value)
                              const cents = e.target.value.trim() ? (toCents(e.target.value) ?? 0) : null
                              setPayments((ps) => ps.map((x) => (x.key === p.key ? { ...x, tenderedCents: cents } : x)))
                            }}
                          />
                        </label>
                      )}
                      {method?.requiresReference && (
                        <input
                          aria-label={`Referencia del pago ${index + 1}`}
                          className={cn(smallInput, 'min-w-0 flex-1')}
                          placeholder="Referencia (n.º de voucher o transferencia)"
                          value={p.reference}
                          onChange={(e) =>
                            setPayments((ps) =>
                              ps.map((x) => (x.key === p.key ? { ...x, reference: e.target.value } : x)),
                            )
                          }
                        />
                      )}
                    </div>
                  </div>
                )
              })}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 text-teal-800 hover:underline"
                  onClick={() => {
                    setTenderedText('')
                    setPayments((ps) => {
                      const first = ps[0]
                      const base =
                        ps.length === 1 && first
                          ? [{ ...first, amountCents: totals.totalCents, tenderedCents: null }]
                          : ps
                      return [
                        ...base,
                        newPayment(activeMethods.find((m) => m.id !== first?.methodId) ?? activeMethods[0]),
                      ]
                    })
                  }}
                >
                  <SplitSquareHorizontal aria-hidden className="size-4" /> Pagar con otro medio también
                </button>
                {split && (
                  <span
                    className={cn('tabular-nums', assigned === totals.totalCents ? 'text-leaf-800' : 'text-amber-800')}
                  >
                    {assigned === totals.totalCents
                      ? 'Pagos completos'
                      : assigned < totals.totalCents
                        ? `Falta ${money(totals.totalCents - assigned)}`
                        : `Sobra ${money(assigned - totals.totalCents)}`}
                  </span>
                )}
                {change !== null && change >= 0 && (
                  <span className="text-base font-semibold text-ink-900 tabular-nums">Cambio {money(change)}</span>
                )}
              </div>
            </fieldset>
          )}

          {showProblems && problems.length > 0 && (
            <Alert tone="warning" title="Antes de cobrar">
              <ul className="list-disc pl-4">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Alert>
          )}

          <Button
            id="pos-cobrar"
            variant="accent"
            size="lg"
            className="w-full"
            loading={confirm.isPending}
            disabled={lines.length === 0}
            onClick={charge}
          >
            Cobrar {money(totals.totalCents)}
            <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white md:inline-flex">F9</Kbd>
          </Button>
          {paymentList.length > 1 && (
            <p className="text-center text-xs text-ink-500">
              {paymentList.map((p) => `${methodById.get(p.methodId)?.name ?? ''} ${money(p.amountCents)}`).join(' + ')}
            </p>
          )}
          {(point.branches.length > 1 || point.warehouses.length > 1) && (
            <Badge tone="neutral" className="self-center">
              {point.branch.name}
              {point.warehouse && lines.some((l) => l.kind === 'producto') ? ` · ${point.warehouse.name}` : ''}
            </Badge>
          )}
        </div>
      </Card>

      {/* Teléfono y tablet: el total queda a la vista mientras se eligen artículos. */}
      {lines.length > 0 && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2.5 shadow-lg md:bottom-0 md:-mx-6 md:px-6 lg:hidden">
          <p className="text-sm text-ink-700">
            {units} {units === 1 ? 'artículo' : 'artículos'}
            <span className="block font-display text-lg font-bold text-ink-900 tabular-nums">
              {money(totals.totalCents)}
            </span>
          </p>
          <Button
            variant="primary"
            onClick={() => document.getElementById('detalle-cobro')?.scrollIntoView({ behavior: 'smooth' })}
          >
            Ver cobro
          </Button>
        </div>
      )}
    </div>
  )
}

/** Aviso cuando la cita pedida desde la agenda o el Inicio no se puede cargar para cobrar. */
function AppointmentChargeNotice({
  failed,
  error,
  retrying,
  onRetry,
  resolution,
  onDismiss,
}: {
  failed: boolean
  error: unknown
  retrying: boolean
  onRetry: () => void
  resolution: AppointmentChargeResolution | null
  onDismiss?: () => void
}) {
  const dismiss = onDismiss && (
    <Button variant="ghost" size="sm" onClick={onDismiss}>
      Cobrar sin la cita
    </Button>
  )
  if (failed)
    return (
      <Alert
        tone="danger"
        title="No se pudo cargar la cita para cobrarla"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="size-4" />}
              loading={retrying}
              onClick={onRetry}
            >
              Reintentar
            </Button>
            {dismiss}
          </>
        }
      >
        {toAppError(error).message} Revise la conexión e intente de nuevo.
      </Alert>
    )
  if (!resolution || resolution.kind === 'lista') return null
  const agenda = (
    <Link to="/agenda" className="inline-flex h-8 items-center px-2 text-sm font-medium text-teal-700 hover:underline">
      Ir a la agenda
    </Link>
  )
  const who = 'appointment' in resolution ? `de ${resolution.appointment.patientName}` : ''
  const messages: Record<Exclude<AppointmentChargeResolution['kind'], 'lista'>, [string, string]> = {
    'no-encontrada': ['No encontramos esa cita', 'Puede haber sido eliminada. Búsquela en la agenda o cobre sin cita.'],
    'otro-dia': [
      `La cita ${who} no se puede cobrar en esta fecha`,
      'Se cobran las citas de hoy y las atenciones finalizadas de días anteriores. Las citas futuras se cobran el día de la atención.',
    ],
    cobrada: [`La cita ${who} ya fue cobrada`, 'Puede ver la venta en el historial de ventas.'],
    'no-cobrable': [
      `La cita ${who} no se puede cobrar`,
      'appointment' in resolution ? `Está marcada como «${STATUS_LABELS[resolution.appointment.status]}».` : '',
    ],
    'servicio-no-disponible': [
      `El servicio de la cita ${who} no está disponible`,
      'El servicio está inactivo en el catálogo. Actívelo en Servicios o agregue otro manualmente.',
    ],
  }
  const [title, body] = messages[resolution.kind]
  return (
    <Alert
      tone="warning"
      title={title}
      actions={
        <>
          {agenda}
          {dismiss}
        </>
      }
    >
      {body}
    </Alert>
  )
}

/** Referencia de tarifa de una atención de un día anterior, bajo su línea de servicio. */
function AttentionTariffNote({
  tariff,
  todayCents,
  unitCents,
}: {
  tariff: AttentionTariff
  todayCents: number | null
  unitCents: number | null
}) {
  const day = formatDateKey(tariff.date, { day: 'numeric', month: 'short' })
  const today = todayCents === null ? 'sin tarifa vigente hoy' : `vigente hoy ${money(todayCents)}`
  if (tariff.kind === 'sin-historial')
    return (
      <p className="text-xs text-amber-800" data-testid="tarifa-atencion">
        Sin tarifa registrada para el {day} · {today}
      </p>
    )
  const historic = toCents(tariff.price)
  const adjusted = unitCents !== null && unitCents !== historic
  return (
    <p className={cn('text-xs', adjusted ? 'text-amber-800' : 'text-ink-600')} data-testid="tarifa-atencion">
      Tarifa del {day}: {money(historic ?? 0)}
      {todayCents !== historic && <> · {today}</>}
      {adjusted && <> · precio ajustado</>}
    </p>
  )
}
