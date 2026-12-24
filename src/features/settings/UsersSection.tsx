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
import { useAuth } from '@/auth/AuthContext'
import { useAppUsers, useStaff } from '@/data/queries'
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

/** Usuarios y perfiles. Solo el administrador: crea cuentas, asigna perfiles y desactiva. Sin registro público. */
export function UsersSection() {
  const users = useAppUsers()
  const gateway = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const { access } = useAuth()
  const [editing, setEditing] = useState<AppUser | 'nuevo' | null>(null)
  const toggle = useMutation({
    mutationFn: (v: { userId: string; active: boolean }) => gateway.users.setActive(v.userId, v.active),
    onSuccess: (r, v) => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      const done = v.active ? 'Usuario reactivado' : 'Usuario desactivado'
      if (r.loginUpdated) toast.success(done)
      else
        toast.success(
          done,
          v.active
            ? 'Recuperó el acceso a los datos. Si no puede ingresar, revise su cuenta en Supabase Auth.'
            : 'Ya no puede ver datos. El inicio de sesión no se pudo bloquear; revíselo en Supabase Auth.',
        )
    },
    onError: (e) => toast.error('No se pudo cambiar el usuario', toAppError(e).message),
  })
  const locked = (u: AppUser) => u.protected || u.userId === access?.userId
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          icon={<Users className="size-4" />}
          title="Usuarios y perfiles"
          description="Tres perfiles: administrador, recepción/caja y técnico. Los permisos los aplica la base de datos."
          actions={
            <Button icon={<UserPlus className="size-4" />} onClick={() => setEditing('nuevo')}>
              Nuevo usuario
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
                locked(u) ? null : (
                  <span className="flex flex-wrap justify-end gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(u)}>
                      Perfil
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={toggle.isPending && toggle.variables?.userId === u.userId}
                      onClick={() => toggle.mutate({ userId: u.userId, active: !u.isActive })}
                    >
                      {u.isActive ? 'Desactivar' : 'Reactivar'}
                    </Button>
                  </span>
                )
              }
            />
          )}
        </QueryState>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-500">
          La cuenta administradora original y su propia cuenta no se modifican aquí. No hay registro público: solo un
          administrador crea cuentas.
        </p>
      </Card>
      <PermissionMatrix />
      {editing && <UserDialog user={editing === 'nuevo' ? null : editing} onClose={() => setEditing(null)} />}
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

/** Alta de una cuenta (con contraseña temporal) o cambio de perfil de una existente. */
function UserDialog({ user, onClose }: { user: AppUser | null; onClose: () => void }) {
  const gateway = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const staff = useStaff()
  const [existing, setExisting] = useState(user !== null)
  const [email, setEmail] = useState(user?.email ?? '')
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [role, setRole] = useState<Role>(user?.role ?? 'recepcion')
  const [staffId, setStaffId] = useState(user?.staffId ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const technicians = (staff.data ?? []).filter((m) => m.isTechnician && m.isActive)
  const save = useMutation({
    mutationFn: () => {
      const profile = {
        email: email.trim(),
        role,
        displayName: displayName.trim(),
        staffId: role === 'tecnico' ? staffId || null : null,
      }
      return existing ? gateway.users.assign(profile) : gateway.users.create({ ...profile, password })
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      toast.success(existing ? 'Perfil guardado' : 'Usuario creado', `${displayName.trim()} · ${ROLE_LABEL[role]}`)
      onClose()
    },
    onError: (e) => setError(toAppError(e).message),
  })
  const submit = () => {
    setError(null)
    if (role === 'tecnico' && !staffId) return setError('Vincule el usuario técnico con su ficha de personal.')
    save.mutate()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={user ? 'Cambiar perfil' : 'Nuevo usuario'}
      description={
        existing
          ? 'Asigna el perfil a una cuenta que ya existe.'
          : 'Entregue la contraseña temporal en persona; puede cambiarla en Configuración → Mi cuenta.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={save.isPending} onClick={submit}>
            {existing ? 'Guardar' : 'Crear usuario'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!user && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={existing} onChange={(e) => setExisting(e.target.checked)} />
            Cuenta existente (solo asignar perfil)
          </label>
        )}
        <InputField
          label="Correo de la cuenta"
          type="email"
          required
          autoComplete="off"
          readOnly={user !== null}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <InputField
          label="Nombre visible"
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <SelectField label="Perfil" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </SelectField>
        <p className="-mt-2 text-xs text-ink-500">{ROLE_DESCRIPTION[role]}</p>
        {role === 'tecnico' && (
          <SelectField
            label="Ficha de personal"
            required
            hint="Verá solo las citas y pacientes de esta persona."
            value={staffId}
            onChange={(e) => setStaffId(e.target.value)}
          >
            <option value="">Seleccione…</option>
            {technicians.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </SelectField>
        )}
        {!existing && (
          <InputField
            label="Contraseña temporal"
            type="password"
            required
            autoComplete="new-password"
            hint="Al menos 10 caracteres, con letras y números."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  )
}
