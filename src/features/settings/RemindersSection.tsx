import { Bell, Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button, IconButton } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { InputField, SelectField, Switch, TextareaField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { queryKeys, useCatalogAction, useReminderSettings, useSettings } from '@/data/queries'
import type { ReminderSettings } from '@/types/domain'
import { offsetLabel } from '../agenda/status-style'
import { TEMPLATE_PLACEHOLDERS, fillTemplate } from '../agenda/whatsapp'
import { useSite } from '@/features/site'

const UNITS = [
  { value: 1440, label: 'días' },
  { value: 60, label: 'horas' },
  { value: 1, label: 'minutos' },
] as const

export function RemindersSection() {
  const query = useReminderSettings()
  return (
    <Card>
      <CardHeader
        icon={<Bell className="size-4" />}
        title="Recordatorios de citas"
        description="Recordatorios internos y mensaje de WhatsApp para envío manual."
      />
      <QueryState query={query}>{(data) => <RemindersForm key={JSON.stringify(data)} initial={data} />}</QueryState>
    </Card>
  )
}

function RemindersForm({ initial }: { initial: ReminderSettings }) {
  const { multiBranch } = useSite()
  const clinic = useSettings()
  const save = useCatalogAction((g, v: ReminderSettings) => g.agenda.updateReminderSettings(v), {
    success: 'Recordatorios guardados',
    invalidate: [queryKeys.reminderSettings, queryKeys.reminders],
  })
  const [enabled, setEnabled] = useState(initial.enabled)
  const [offsets, setOffsets] = useState(initial.offsetsMinutes)
  const [template, setTemplate] = useState(initial.whatsappTemplate)
  const [countryCode, setCountryCode] = useState(initial.countryCode)
  const [amount, setAmount] = useState('1')
  const [unit, setUnit] = useState<number>(60)
  const [error, setError] = useState<string | null>(null)

  const add = () => {
    const minutes = Number(amount) * unit
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 20160) {
      return setError('Anticipación entre 1 minuto y 14 días.')
    }
    if (offsets.length >= 5) return setError('Máximo 5 recordatorios por cita.')
    setError(null)
    setOffsets([...new Set([...offsets, minutes])].sort((a, b) => b - a))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (template.trim().length < 10) return setError('El mensaje debe tener al menos 10 caracteres.')
    if (!/^\d{1,4}$/.test(countryCode)) return setError('Código de país: de 1 a 4 dígitos.')
    setError(null)
    save.mutate({ enabled, offsetsMinutes: offsets, whatsappTemplate: template.trim(), countryCode })
  }

  const preview = fillTemplate(template, {
    paciente: 'Paciente de ejemplo',
    servicio: 'Servicio',
    fecha: 'lunes 21 de diciembre',
    hora: '09:30',
    tecnico: 'Técnico',
    sucursal: 'Sucursal',
    clinica: clinic.data?.tradeName ?? 'Podo Life',
  })

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 px-5 py-5">
      <Switch
        label="Generar recordatorios"
        description="Al agendar o reprogramar se crean recordatorios pendientes; aparecen en la agenda al vencer."
        checked={enabled}
        onChange={setEnabled}
      />
      <div>
        <p className="text-sm font-medium text-ink-800">Anticipación</p>
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Recordatorios configurados">
          {offsets.length === 0 && <li className="text-sm text-ink-500">Sin recordatorios.</li>}
          {offsets.map((m) => (
            <li
              key={m}
              className="flex items-center gap-1 rounded-full bg-teal-50 py-0.5 pr-1 pl-3 text-sm text-teal-800 ring-1 ring-teal-200"
            >
              {offsetLabel(m)}
              <IconButton
                label={`Quitar ${offsetLabel(m)}`}
                size="sm"
                onClick={() => setOffsets(offsets.filter((x) => x !== m))}
              >
                <X className="size-3.5" />
              </IconButton>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <InputField
            label="Cantidad"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
            containerClassName="w-24"
          />
          <SelectField
            label="Unidad"
            value={unit}
            onChange={(e) => setUnit(Number(e.target.value))}
            containerClassName="w-32"
          >
            {UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </SelectField>
          <Button variant="secondary" icon={<Plus className="size-4" />} onClick={add}>
            Agregar
          </Button>
        </div>
      </div>
      <TextareaField
        label="Mensaje de WhatsApp"
        value={template}
        onChange={(e) => setTemplate(e.target.value)}
        maxLength={1000}
        hint={`Marcadores: ${TEMPLATE_PLACEHOLDERS.filter((p) => multiBranch || p !== 'sucursal')
          .map((p) => `{${p}}`)
          .join(' ')}`}
      />
      <div className="rounded-xl bg-ink-50 p-4 text-sm text-ink-800 ring-1 ring-line">
        <p className="mb-1 text-xs font-semibold tracking-wide text-ink-500 uppercase">Vista previa</p>
        <p className="whitespace-pre-line">{preview}</p>
      </div>
      <InputField
        label="Código de país para teléfonos locales"
        inputMode="numeric"
        value={countryCode}
        onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, ''))}
        hint="Se antepone a los números de 8 dígitos (Nicaragua: 505)."
        containerClassName="max-w-xs"
      />
      <Alert tone="info" title="Envío manual, sin costo">
        La aplicación abre WhatsApp con el mensaje escrito; la persona revisa y lo envía, sin costo adicional. Los
        cambios aplican a las citas que se agenden o reprogramen desde ahora.
      </Alert>
      {error && <p className="text-sm font-medium text-rose-700">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  )
}
