import { Check, Minus, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { InputField, SelectField } from '@/components/ui/Field'
import { QueryState } from '@/components/ui/QueryState'
import { useToast } from '@/components/ui/Toast'
import { toAppError } from '@/data/errors'
import { useGateway } from '@/data/GatewayContext'
import { useAppUsers } from '@/data/queries'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  PERMISSION_GROUPS,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  ROLE_PERMISSIONS,
  type AppUser,
  type Role,
} from '@/types/access'

const ROLES: Role[] = ['administrador', 'recepcion', 'tecnico']

/** Usuarios y perfiles. Las cuentas se crean en Supabase Auth (sin registro público); aquí se les asigna perfil. */
export function UsersSection() {
  const users = useAppUsers()
  const gateway = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const toggle = useMutation({
    mutationFn: (v: { userId: string; active: boolean }) => gateway.users.setActive(v.userId, v.active),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
    onError: (e) => toast.error('No se pudo cambiar el usuario', toAppError(e).message),
  })
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          icon={<Users className="size-4" />}
          title="Usuarios y perfiles"
          description="Tres perfiles: administrador, recepción/caja y técnico. Los permisos los aplica la base de datos."
          actions={
            <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>
              Asignar perfil
            </Button>
          }
        />
        <QueryState query={users}>
          {(rows) => (
            <DataTable<AppUser>
              rows={rows}
              caption="Usuarios"
              getRowKey={(u) => u.userId}
              columns={[
                {
                  key: 'n',
                  header: 'Usuario',
                  primary: true,
                  cell: (u) => (
                    <span className="flex flex-col">
                      <span className="font-medium">{u.displayName}</span>
                      <span className="text-xs break-all text-ink-500">{u.email}</span>
                    </span>
                  ),
                },
                { key: 'r', header: 'Perfil', cell: (u) => <Badge tone="teal">{ROLE_LABEL[u.role]}</Badge> },
                {
                  key: 'a',
                  header: 'Estado',
                  cell: (u) =>
                    u.protected ? (
                      <Badge tone="brand">Cuenta administradora</Badge>
                    ) : u.isActive ? (
                      <Badge tone="success">Activo</Badge>
                    ) : (
                      <Badge>Desactivado</Badge>
                    ),
                },
              ]}
              actions={(u) =>
                u.protected ? null : (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={toggle.isPending}
                    onClick={() => toggle.mutate({ userId: u.userId, active: !u.isActive })}
                  >
                    {u.isActive ? 'Desactivar' : 'Reactivar'}
                  </Button>
                )
              }
            />
          )}
        </QueryState>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-500">
          La cuenta administradora original no se modifica desde la aplicación. No hay registro público: cada cuenta
          nueva la crea el propietario en Supabase Auth y luego se le asigna un perfil aquí.
        </p>
      </Card>
      <PermissionMatrix />
      <AssignDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  )
}

export function PermissionMatrix() {
  return (
    <Card>
      <CardHeader title="Matriz de permisos" description="Qué puede hacer cada perfil." />
      <div className="grid gap-3 px-5 pt-4 md:grid-cols-3">
        {ROLES.map((r) => (
          <div key={r} className="rounded-xl border border-line p-3">
            <p className="text-sm font-semibold text-ink-900">{ROLE_LABEL[r]}</p>
            <p className="mt-1 text-xs text-ink-500">{ROLE_DESCRIPTION[r]}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto px-5 py-4">
        <table className="w-full min-w-[30rem] text-sm" aria-label="Permisos por perfil">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-500">
              <th className="py-2 font-medium">Permiso</th>
              {ROLES.map((r) => (
                <th key={r} className="px-2 py-2 text-center font-medium">
                  {ROLE_LABEL[r]}
                </th>
              ))}
            </tr>
          </thead>
          {PERMISSION_GROUPS.map((g) => (
            <tbody key={g.title}>
              <tr>
                <th
                  colSpan={4}
                  className="pt-3 pb-1 text-left text-xs font-semibold tracking-wide text-ink-600 uppercase"
                >
                  {g.title}
                </th>
              </tr>
              {g.items.map((i) => (
                <tr key={i.permission} className="border-b border-ink-100">
                  <td className="py-1.5 pr-2">{i.label}</td>
                  {ROLES.map((r) => {
                    const yes = ROLE_PERMISSIONS[r].includes(i.permission)
                    return (
                      <td key={r} className="px-2 py-1.5 text-center">
                        {yes ? (
                          <Check aria-label="Permitido" className="mx-auto size-4 text-leaf-700" />
                        ) : (
                          <Minus aria-label="No permitido" className="mx-auto size-4 text-ink-300" />
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  )
}

function AssignDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const gateway = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [role, setRole] = useState<'recepcion' | 'tecnico'>('recepcion')
  const [error, setError] = useState<string | null>(null)
  const assign = useMutation({
    mutationFn: () => gateway.users.assign({ email: email.trim(), role, displayName: displayName.trim() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('Perfil asignado', `${displayName.trim()} · ${ROLE_LABEL[role]}`)
      close()
    },
    onError: (e) => setError(toAppError(e).message),
  })
  const close = () => {
    setEmail('')
    setDisplayName('')
    setRole('recepcion')
    setError(null)
    onClose()
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      size="sm"
      title="Asignar perfil"
      description="La cuenta ya debe existir en Supabase Auth."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button loading={assign.isPending} onClick={() => assign.mutate()}>
            Asignar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <InputField
          label="Correo de la cuenta"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <InputField
          label="Nombre visible"
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <SelectField label="Perfil" value={role} onChange={(e) => setRole(e.target.value as 'recepcion' | 'tecnico')}>
          <option value="recepcion">{ROLE_LABEL.recepcion}</option>
          <option value="tecnico">{ROLE_LABEL.tecnico}</option>
        </SelectField>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  )
}
