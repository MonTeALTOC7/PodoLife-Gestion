import { Building2, Save } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { InputField, TextareaField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { useSettings, useUpdateSettings } from '@/data/queries'
import { formatDateTime } from '@/lib/format'
import type { ClinicSettings } from '@/types/domain'
import { clinicSchema, fieldErrors } from './schemas'

export function ClinicSection() {
  const query = useSettings()
  return (
    <Card>
      <CardHeader
        icon={<Building2 className="size-4" />}
        title="Datos de la clínica"
        description="Se usan en comprobantes internos y reportes."
      />
      <QueryState query={query}>{(data) => <ClinicForm key={data.updatedAt} settings={data} />}</QueryState>
    </Card>
  )
}

function ClinicForm({ settings }: { settings: ClinicSettings }) {
  const mutation = useUpdateSettings()
  const [values, setValues] = useState({
    tradeName: settings.tradeName,
    legalName: settings.legalName ?? '',
    taxId: settings.taxId ?? '',
    phone: settings.phone ?? '',
    email: settings.email ?? '',
    address: settings.address ?? '',
    receiptFooter: settings.receiptFooter ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }))

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const parsed = clinicSchema.safeParse(values)
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    mutation.mutate(parsed.data)
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-4 px-5 py-5 md:grid-cols-2">
        <InputField
          label="Nombre comercial"
          required
          value={values.tradeName}
          onChange={set('tradeName')}
          error={errors.tradeName}
          autoComplete="organization"
        />
        <InputField
          label="Razón social"
          value={values.legalName}
          onChange={set('legalName')}
          error={errors.legalName}
        />
        <InputField
          label="RUC / identificación fiscal"
          value={values.taxId}
          onChange={set('taxId')}
          error={errors.taxId}
        />
        <InputField
          label="Teléfono"
          type="tel"
          value={values.phone}
          onChange={set('phone')}
          error={errors.phone}
          autoComplete="tel"
        />
        <InputField
          label="Correo electrónico"
          type="email"
          value={values.email}
          onChange={set('email')}
          error={errors.email}
          autoComplete="email"
        />
        <InputField
          label="Dirección"
          value={values.address}
          onChange={set('address')}
          error={errors.address}
          autoComplete="street-address"
        />
        <TextareaField
          label="Pie de comprobante"
          hint="Texto opcional al pie de los comprobantes internos."
          value={values.receiptFooter}
          onChange={set('receiptFooter')}
          error={errors.receiptFooter}
          containerClassName="md:col-span-2"
        />
        <div className="flex flex-wrap gap-2 md:col-span-2">
          <Badge tone="neutral">Moneda: córdoba (NIO)</Badge>
          <Badge tone="neutral">Zona horaria: America/Managua</Badge>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-3 border-t border-line bg-ink-50/60 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-ink-500">Última actualización: {formatDateTime(settings.updatedAt)}</p>
        <Button type="submit" loading={mutation.isPending} icon={<Save className="size-4" />}>
          Guardar cambios
        </Button>
      </div>
    </form>
  )
}
