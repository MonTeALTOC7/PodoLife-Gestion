import { CalendarClock, ClipboardPen, Lightbulb, Stethoscope } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthContext'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { InputField, SelectField, TextareaField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { usePatientNotes } from '@/data/queries'
import { clinicDateKey, formatDateKey, formatDateTime } from '@/lib/format'
import { NOTE_KIND_LABEL, type PatientNote, type PatientNoteKind } from '@/types/access'
import { useQueryClient } from '@tanstack/react-query'

const KINDS: PatientNoteKind[] = ['observacion', 'seguimiento', 'recomendacion']

/** Última recomendación y próximos seguimientos pactados (solo con acceso clínico). */
export function ClinicalSummary({ patientId }: { patientId: string }) {
  const { can } = useAuth()
  const notes = usePatientNotes(patientId, can('clinical.read'))
  if (!can('clinical.read') || !notes.data) return null
  const today = clinicDateKey()
  const recommendation = notes.data.find((n) => n.kind === 'recomendacion')
  const followUps = notes.data
    .filter((n) => n.followUpOn && n.followUpOn >= today)
    .toSorted((a, b) => (a.followUpOn ?? '').localeCompare(b.followUpOn ?? ''))
  if (!recommendation && followUps.length === 0) return null
  return (
    <Card className="px-5 py-4" role="region" aria-label="Recomendaciones y seguimiento">
      <div className="grid gap-4 md:grid-cols-2">
        {recommendation && (
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-teal-800 uppercase">
              <Lightbulb className="size-3.5" aria-hidden /> Última recomendación
            </p>
            <p className="mt-1 text-sm whitespace-pre-line text-ink-900">{recommendation.body}</p>
            <p className="mt-1 text-xs text-ink-500">
              {recommendation.authorName} · {formatDateTime(recommendation.createdAt)}
            </p>
          </div>
        )}
        {followUps.length > 0 && (
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-teal-800 uppercase">
              <CalendarClock className="size-3.5" aria-hidden /> Seguimiento pactado
            </p>
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              {followUps.map((n) => (
                <li key={n.id}>
                  <strong className="tabular-nums">
                    {formatDateKey(n.followUpOn!, { day: 'numeric', month: 'long', year: 'numeric' })}
                  </strong>{' '}
                  · {n.body.slice(0, 80)}
                  {n.body.length > 80 ? '…' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}

/** Notas clínicas de solo adición: se corrigen con una nota nueva, nunca se reescriben. */
export function ClinicalNotes({ patientId, active }: { patientId: string; active: boolean }) {
  const { can } = useAuth()
  const read = can('clinical.read')
  const notes = usePatientNotes(patientId, read)
  const [kind, setKind] = useState<PatientNoteKind>('observacion')
  const [body, setBody] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [corrects, setCorrects] = useState<PatientNote | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // El formulario se abre solo cuando se va a escribir: primero se leen las notas.
  const [writing, setWriting] = useState(false)
  const g = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  if (!read) return null

  async function submit() {
    setError(null)
    if (body.trim().length < 3) return setError('Escriba la nota (mínimo 3 caracteres).')
    setBusy(true)
    try {
      await g.patients.addNote({
        patientId,
        kind,
        body: body.trim(),
        followUpOn: followUp || null,
        correctsId: corrects?.id ?? null,
      })
      await qc.invalidateQueries({ queryKey: ['patients', patientId, 'notes'] })
      toast.success(corrects ? 'Corrección registrada' : 'Nota guardada')
      setBody('')
      setFollowUp('')
      setCorrects(null)
      setWriting(false)
    } catch (e) {
      setError(toAppError(e).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card role="region" aria-label="Notas clínicas">
      <CardHeader
        icon={<Stethoscope className="size-4" />}
        title="Observaciones clínicas y seguimiento"
        description="Quedan con autor y fecha y no se pueden editar: una corrección se registra como nota nueva."
      />
      {can('clinical.write') && active && !writing && !corrects && (
        <div className="border-b border-line px-5 py-3">
          <Button variant="secondary" icon={<ClipboardPen className="size-4" />} onClick={() => setWriting(true)}>
            Agregar nota
          </Button>
        </div>
      )}
      {can('clinical.write') && active && (writing || corrects) && (
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4">
          {corrects && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-ink-700">
              Corrigiendo la nota del {formatDateTime(corrects.createdAt)}.{' '}
              <button type="button" className="font-medium text-teal-700 underline" onClick={() => setCorrects(null)}>
                Cancelar corrección
              </button>
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <SelectField label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as PatientNoteKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {NOTE_KIND_LABEL[k]}
                </option>
              ))}
            </SelectField>
            <InputField
              label="Próximo seguimiento (opcional)"
              type="date"
              min={clinicDateKey()}
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
            />
          </div>
          <TextareaField label="Nota" required rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
          {error && (
            <p role="alert" className="text-sm font-medium text-rose-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button icon={<ClipboardPen className="size-4" />} loading={busy} onClick={() => void submit()}>
              Guardar nota
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setWriting(false)
                setCorrects(null)
                setError(null)
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <QueryState query={notes}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="px-5 py-4 text-sm text-ink-500">Aún no hay notas clínicas.</p>
          ) : (
            <ol className="divide-y divide-line">
              {rows.map((n) => (
                <li key={n.id} className="flex flex-col gap-1 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
                    <Badge
                      tone={n.kind === 'recomendacion' ? 'teal' : n.kind === 'seguimiento' ? 'warning' : 'neutral'}
                    >
                      {NOTE_KIND_LABEL[n.kind]}
                    </Badge>
                    <span>
                      {n.authorName} · {formatDateTime(n.createdAt)}
                    </span>
                    {n.correctsId && <Badge>Corrige una nota anterior</Badge>}
                  </div>
                  <p className="text-sm whitespace-pre-line text-ink-900">{n.body}</p>
                  {n.followUpOn && (
                    <p className="text-xs text-ink-600">
                      Seguimiento: {formatDateKey(n.followUpOn, { day: 'numeric', month: 'long', year: 'numeric' })}
                    </p>
                  )}
                  {can('clinical.write') && active && (
                    <button
                      type="button"
                      className="w-fit text-xs font-medium text-teal-700 hover:underline"
                      onClick={() => {
                        setCorrects(n)
                        setKind(n.kind)
                      }}
                    >
                      Corregir con una nota nueva
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )
        }
      </QueryState>
    </Card>
  )
}
