import { Pencil, Plus, Power, Trash2 } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button, IconButton } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { QueryState } from '@/components/ui/QueryState'
import type { useCrudMutations } from '@/data/queries'

interface Entity {
  id: string
  name: string
  isActive: boolean
}

export interface FormRenderProps<T, I> {
  initial: T | null
  formId: string
  onValid: (input: I) => void
}

/** Sección administrable: lista, alta/edición en diálogo, activar/desactivar y baja sin dependencias. */
export function CrudSection<T extends Entity, I extends { isActive: boolean }>({
  title,
  description,
  icon,
  noun,
  query,
  columns,
  mutations,
  emptyTitle,
  emptyDescription,
  renderForm,
  blocked,
}: {
  title: string
  description: string
  icon: ReactNode
  noun: { singular: string; article: 'el' | 'la' }
  query: Parameters<typeof QueryState<T[]>>[0]['query']
  columns: Column<T>[]
  mutations: ReturnType<typeof useCrudMutations<T, I>>
  emptyTitle: string
  emptyDescription: string
  renderForm: (props: FormRenderProps<T, I>) => ReactNode
  /** Motivo por el cual no se puede crear todavía (dependencia faltante). */
  blocked?: ReactNode
}) {
  const formId = useId()
  const [editing, setEditing] = useState<T | 'new' | null>(null)
  const [deleting, setDeleting] = useState<T | null>(null)
  const saving = mutations.create.isPending || mutations.update.isPending

  const close = () => setEditing(null)

  function onValid(input: I) {
    if (editing === 'new') {
      mutations.create.mutate(input, { onSuccess: close })
    } else if (editing) {
      mutations.update.mutate({ id: editing.id, input }, { onSuccess: close })
    }
  }

  const addButton = (
    <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')} disabled={Boolean(blocked)}>
      Agregar
    </Button>
  )

  return (
    <Card>
      <CardHeader icon={icon} title={title} description={description} actions={addButton} />
      {blocked && <div className="px-5 pt-4">{blocked}</div>}
      <QueryState query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState compact icon={icon} title={emptyTitle} description={emptyDescription} />
          ) : (
            <DataTable
              rows={rows}
              columns={columns}
              getRowKey={(r) => r.id}
              caption={title}
              actions={(row) => (
                <div className="flex justify-end gap-1">
                  <IconButton label={`Editar ${row.name}`} size="sm" onClick={() => setEditing(row)}>
                    <Pencil className="size-4" />
                  </IconButton>
                  <IconButton
                    label={`${row.isActive ? 'Desactivar' : 'Activar'} ${row.name}`}
                    size="sm"
                    disabled={mutations.update.isPending}
                    onClick={() =>
                      mutations.update.mutate({ id: row.id, input: { isActive: !row.isActive } as Partial<I> })
                    }
                  >
                    <Power className={row.isActive ? 'size-4 text-leaf-700' : 'size-4 text-ink-500'} />
                  </IconButton>
                  <IconButton label={`Eliminar ${row.name}`} size="sm" onClick={() => setDeleting(row)}>
                    <Trash2 className="size-4 text-rose-700" />
                  </IconButton>
                </div>
              )}
            />
          )
        }
      </QueryState>

      <Dialog
        open={editing !== null}
        onClose={close}
        title={editing === 'new' ? `Agregar ${noun.singular}` : `Editar ${noun.singular}`}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              Guardar
            </Button>
          </>
        }
      >
        {editing !== null && renderForm({ initial: editing === 'new' ? null : editing, formId, onValid })}
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        size="sm"
        title={`Eliminar ${noun.singular}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={mutations.remove.isPending}
              onClick={() => deleting && mutations.remove.mutate(deleting.id, { onSettled: () => setDeleting(null) })}
            >
              Eliminar
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-700">
          ¿Eliminar {noun.article} {noun.singular} <strong>{deleting?.name}</strong>? Solo es posible si no tiene
          registros relacionados; en ese caso, desactívelo.
        </p>
        <Alert tone="warning" className="mt-3">
          Esta acción no se puede deshacer.
        </Alert>
      </Dialog>
    </Card>
  )
}
