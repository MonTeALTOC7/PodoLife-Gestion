import { useAuth } from '@/auth/AuthContext'
import { Ban, CircleCheck, Printer, Share2 } from 'lucide-react'
import { useState } from 'react'
import { usePrint } from '@/components/print/print-context'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { TextareaField } from '@/components/ui/Field'
import { TableSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useCommerceAction, useSale, useSettings } from '@/data/queries'
import { formatCurrency } from '@/lib/format'
import type { Sale, SaleLine } from '@/types/domain'
import { NextAppointmentOffer } from '../agenda/NextAppointmentOffer'
import { Receipt } from './Receipt'
import { receiptText } from './receipt-text'

/** Comprobante de una venta con impresión/PDF y anulación justificada. */
export function SaleDialog({
  saleId,
  onClose,
  justCreated = false,
}: {
  saleId: string | null
  onClose: () => void
  justCreated?: boolean
}) {
  const sale = useSale(saleId)
  const { can } = useAuth()
  const settings = useSettings()
  const { print } = usePrint()
  const toast = useToast()
  const [voiding, setVoiding] = useState(false)
  const [reason, setReason] = useState('')
  const voidSale = useCommerceAction((g, v: { id: string; reason: string }) => g.commerce.voidSale(v.id, v.reason))

  const close = () => {
    setVoiding(false)
    setReason('')
    onClose()
  }

  const data = sale.data
  const printReceipt = () =>
    data && print(<Receipt sale={data} settings={settings.data} />, `Comprobante ${data.number}`)
  // Menú de compartir del propio teléfono o computadora; donde no existe, se copia el texto.
  const share = async () => {
    if (!data) return
    const title = `Comprobante ${data.number}`
    const text = receiptText(data, settings.data)
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title, text })
      else {
        await navigator.clipboard.writeText(text)
        toast.success('Comprobante copiado', 'Péguelo en el mensaje que vaya a enviar.')
      }
    } catch (e) {
      // Cerrar el menú de compartir no es un error.
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        toast.error('No se pudo compartir', 'Use «Imprimir o PDF» y envíe el archivo.')
    }
  }

  return (
    <Dialog
      open={saleId !== null}
      onClose={close}
      size="md"
      title={justCreated ? 'Venta registrada' : data ? `Venta ${data.number}` : 'Venta'}
      footer={
        data &&
        (voiding ? (
          <>
            <Button variant="secondary" onClick={() => setVoiding(false)}>
              Volver
            </Button>
            <Button
              variant="danger"
              icon={<Ban className="size-4" />}
              loading={voidSale.isPending}
              disabled={reason.trim().length < 5}
              onClick={() =>
                voidSale.mutate(
                  { id: data.id, reason: reason.trim() },
                  {
                    onSuccess: () => {
                      toast.success(`Venta ${data.number} anulada`, 'Las existencias y comisiones se revirtieron.')
                      setVoiding(false)
                      setReason('')
                    },
                    onError: (e) => toast.error('No se anuló la venta', toAppError(e).message),
                  },
                )
              }
            >
              Confirmar anulación
            </Button>
          </>
        ) : (
          <>
            {data.status === 'confirmada' && !justCreated && can('sales.void') && (
              <Button variant="ghost" icon={<Ban className="size-4" />} onClick={() => setVoiding(true)}>
                Anular
              </Button>
            )}
            <Button variant="secondary" icon={<Share2 className="size-4" />} onClick={() => void share()}>
              Compartir
            </Button>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={printReceipt}>
              Imprimir o PDF
            </Button>
            <Button variant={justCreated ? 'accent' : 'primary'} onClick={close}>
              {justCreated ? 'Nueva venta' : 'Cerrar'}
            </Button>
          </>
        ))
      }
    >
      {sale.isPending ? (
        <TableSkeleton rows={5} />
      ) : sale.isError || !data ? (
        <Alert tone="danger" title="No se pudo cargar la venta">
          {toAppError(sale.error).message}
        </Alert>
      ) : voiding ? (
        <div className="flex flex-col gap-4">
          <Alert tone="warning" title={`Anular la venta ${data.number}`}>
            La venta no se borra: queda registrada como anulada, los productos regresan al inventario y las comisiones
            se revierten. Si hay una caja abierta, la devolución del efectivo sale de esa caja.
          </Alert>
          <TextareaField
            label="Motivo de la anulación"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            hint="Mínimo 5 caracteres. Quedará en el historial."
            autoFocus
          />
        </div>
      ) : (
        // Enfocable para poder desplazarlo con el teclado en pantallas pequeñas.
        <div className="flex flex-col gap-4" tabIndex={0} role="group" aria-label="Detalle de la venta">
          {justCreated && data.status === 'confirmada' && <ChargeSuccess sale={data} />}
          {justCreated && data.patientId && data.status === 'confirmada' && (
            <div className="rounded-xl border border-teal-100 bg-teal-50/40 p-3">
              <NextAppointmentOffer
                patientId={data.patientId}
                fromAppointmentId={data.appointmentId}
                fallback={followUpFromLines(data.lines, data.branchId)}
              />
            </div>
          )}
          <Receipt sale={data} settings={settings.data} />
        </div>
      )}
    </Dialog>
  )
}

/** Confirmación visible del cobro: cuánto se cobró y cuánto cambio entregar. */
function ChargeSuccess({ sale }: { sale: Sale }) {
  const change = Number(sale.changeTotal)
  return (
    <div role="status" className="flex flex-col items-center gap-1 rounded-xl bg-leaf-50 p-4 text-center">
      <CircleCheck aria-hidden className="size-10 text-leaf-800" />
      <p className="font-display text-lg font-bold text-ink-900">Cobro de {formatCurrency(sale.total)} guardado</p>
      {change > 0 && (
        <p className="text-base font-semibold text-ink-900">Entregue {formatCurrency(change)} de cambio</p>
      )}
    </div>
  )
}

/** Sin cita de origen, el seguimiento parte del primer servicio cobrado y su técnico. */
function followUpFromLines(lines: readonly SaleLine[], branchId: string) {
  const service = lines.find((l) => l.kind === 'servicio' && l.serviceId)
  return { serviceId: service?.serviceId ?? null, staffId: service?.staffId ?? null, branchId }
}
