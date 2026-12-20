import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, Switch, TextareaField } from '@/components/ui/Field'
import { queryKeys, useCatalogAction } from '@/data/queries'
import type { Patient, PatientInput } from '@/types/domain'
import { fieldErrors } from '../settings/schemas'
import { patientFormValues, patientSchema } from './schema'

/**
 * Alta y edición de pacientes. `initialName` permite el alta rápida desde la agenda.
 * Devuelve el id guardado en `onSaved`.
 */
export function PatientEditor({
  open,
  patient,
  initialName,
  onClose,
  onSaved,
}: {
  open: boolean
  patient: Patient | null
  initialName?: string
  onClose: () => void
  onSaved?: (id: string) => void
}) {
  const formId = useId()
  const save = useCatalogAction(
    (g, v: { id: string | null; input: PatientInput }) => g.patients.save(v.id, v.input),
    {
      success: patient ? 'Paciente actualizado' : 'Paciente registrado',
      invalidate: [queryKeys.patients, queryKeys.agenda],
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={patient ? `Editar ${patient.fullName}` : 'Registrar paciente'}
      description={
        patient
          ? `Código ${patient.code}. Los cambios se reflejan en la agenda y el historial.`
          : 'Registro único: busque antes para evitar duplicados.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} loading={save.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      {open && (
        <PatientForm
          key={patient?.id ?? 'new'}
          formId={formId}
          initial={patient ?? (initialName ? { fullName: initialName } : null)}
          onValid={(input) =>
            save.mutate(
              { id: patient?.id ?? null, input },
              {
                onSuccess: (id) => {
                  onSaved?.(id as string)
                  onClose()
                },
              },
            )
          }
        />
      )}
    </Dialog>
  )
}

function PatientForm({
  formId,
  initial,
  onValid,
}: {
  formId: string
  initial: Partial<PatientInput> | null
  onValid: (input: PatientInput) => void
}) {
  const [v, setV] = useState(() => patientFormValues(initial))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }))

  function submit(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    const parsed = patientSchema.safeParse(v)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    onValid(parsed.data)
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <InputField
        label="Nombre completo"
        required
        autoFocus
        autoComplete="off"
        value={v.fullName}
        onChange={(e) => set({ fullName: e.target.value })}
        error={errors.fullName}
        containerClassName="sm:col-span-2"
      />
      <InputField
        label="Teléfono"
        type="tel"
        inputMode="tel"
        value={v.phone}
        onChange={(e) => set({ phone: e.target.value })}
        error={errors.phone}
        hint="Para recordatorios por WhatsApp."
      />
      <InputField
        label="Teléfono alterno"
        type="tel"
        inputMode="tel"
        value={v.phoneAlt}
        onChange={(e) => set({ phoneAlt: e.target.value })}
        error={errors.phoneAlt}
      />
      <InputField
        label="Correo"
        type="email"
        value={v.email}
        onChange={(e) => set({ email: e.target.value })}
        error={errors.email}
      />
      <InputField
        label="Identificación"
        value={v.nationalId}
        onChange={(e) => set({ nationalId: e.target.value.toUpperCase() })}
        error={errors.nationalId}
        hint="Opcional. Única por paciente."
      />
      <InputField
        label="Fecha de nacimiento"
        type="date"
        value={v.birthDate}
        onChange={(e) => set({ birthDate: e.target.value })}
        error={errors.birthDate}
      />
      <InputField
        label="Dirección"
        value={v.address}
        onChange={(e) => set({ address: e.target.value })}
        error={errors.address}
      />
      <TextareaField
        label="Observaciones administrativas"
        value={v.notes}
        onChange={(e) => set({ notes: e.target.value })}
        error={errors.notes}
        hint="No es expediente clínico."
        containerClassName="sm:col-span-2"
      />
      <div className="flex flex-col gap-3 sm:col-span-2">
        <Switch
          label="Acepta recordatorios por WhatsApp"
          description="Se prepara el mensaje para envío manual; no se envía automáticamente."
          checked={v.whatsappConsent}
          onChange={(whatsappConsent) => set({ whatsappConsent })}
        />
        <Switch
          label="Activo"
          description="Un paciente inactivo no se puede agendar; su historial se conserva."
          checked={v.isActive}
          onChange={(isActive) => set({ isActive })}
        />
      </div>
    </form>
  )
}
