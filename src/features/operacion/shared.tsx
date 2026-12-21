import { Ban } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { SelectField, TextareaField } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import type { PaymentMethod } from '@/types/domain'
import type { useBranchChoice } from './hooks'
import { parseMoney } from './money'

export function BranchSelect({ value }: { value: ReturnType<typeof useBranchChoice> }) {
  if (value.branches.length < 2) return null
  return (
    <SelectField
      label="Sucursal"
      value={value.branch?.id ?? ''}
      onChange={(e) => value.setBranchId(e.target.value)}
      containerClassName="sm:w-56"
    >
      {value.branches.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </SelectField>
  )
}

/** Medio de pago con referencia cuando el medio la exige. */
export function PaymentMethodFields({
  methods,
  methodId,
  onMethod,
  reference,
  onReference,
  label = 'Medio de pago',
}: {
  methods: PaymentMethod[]
  methodId: string
  onMethod: (id: string) => void
  reference: string
  onReference: (value: string) => void
  label?: string
}) {
  const method = methods.find((m) => m.id === methodId)
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectField label={label} value={methodId} onChange={(e) => onMethod(e.target.value)} required>
        {methods.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </SelectField>
      {method?.requiresReference && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-800">
          Referencia
          <input
            className="h-10 rounded-lg border border-line bg-surface px-3 text-sm"
            value={reference}
            onChange={(e) => onReference(e.target.value)}
            placeholder="N.º de voucher o transferencia"
          />
        </label>
      )}
    </div>
  )
}

/** Anulación con motivo (mínimo 5 caracteres): el registro queda visible y marcado como anulado. */
export function VoidDialog({
  open,
  title,
  explanation,
  onClose,
  onConfirm,
  done,
}: {
  open: boolean
  title: string
  explanation: ReactNode
  onClose: () => void
  onConfirm: (reason: string) => Promise<unknown>
  done: string
}) {
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const toast = useToast()
  const close = () => {
    setReason('')
    onClose()
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      size="sm"
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Volver
          </Button>
          <Button
            variant="danger"
            icon={<Ban className="size-4" />}
            loading={pending}
            disabled={reason.trim().length < 5}
            onClick={async () => {
              setPending(true)
              try {
                await onConfirm(reason.trim())
                toast.success(done)
                close()
              } catch (e) {
                toast.error('No se pudo anular', toAppError(e).message)
              } finally {
                setPending(false)
              }
            }}
          >
            Confirmar anulación
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="warning" title="No se borra">
          {explanation}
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
    </Dialog>
  )
}

/** Campo de monto en córdobas (texto controlado: admite coma o punto decimal). */
export function MoneyField({
  label,
  value,
  onChange,
  hint,
  required,
  autoFocus,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: ReactNode
  required?: boolean
  autoFocus?: boolean
  className?: string
}) {
  const invalid = value.trim() !== '' && parseMoney(value) === null
  return (
    <label className={`flex flex-col gap-1.5 text-sm font-medium text-ink-800 ${className ?? ''}`}>
      <span>
        {label}
        {required && (
          <span aria-hidden className="text-rose-600">
            {' '}
            *
          </span>
        )}
      </span>
      <span className="flex h-10 items-center rounded-lg border border-line bg-surface focus-within:ring-2 focus-within:ring-teal-500">
        <span className="pl-3 text-ink-500">C$</span>
        <input
          inputMode="decimal"
          className="h-full w-full rounded-lg bg-transparent px-2 text-right text-sm tabular-nums outline-none"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid || undefined}
          autoFocus={autoFocus}
        />
      </span>
      {invalid ? (
        <span className="text-xs font-medium text-rose-700">Escriba un monto válido (ej. 150.50).</span>
      ) : (
        hint && <span className="text-xs font-normal text-ink-500">{hint}</span>
      )}
    </label>
  )
}
