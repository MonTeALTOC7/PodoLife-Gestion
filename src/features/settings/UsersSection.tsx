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
import { formatDateTime } from '@/lib/format'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  FIXED_PERMISSIONS,
  PERMISSION_GROUPS,
  permissionChanges,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  ROLE_PERMISSIONS,
  togglePermission,
  type AppUser,
  type Permission,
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
  const [customizing, setCustomizing] = useState<AppUser | null>(null)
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
            ? 'Recuperó el acceso a los datos. Si no puede ingresar, avise a soporte.'
            : 'Ya no puede ver ni cambiar datos. Avise a soporte para bloquear también su inicio de sesión.',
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
          description="El perfil es el punto de partida; en «Permisos» puede dar o quitar accesos a cada persona."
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
                {
                  key: 'r',
                  header: 'Perfil',
                  cell: (u) => (
                    <span className="flex flex-wrap gap-1">
                      <Badge tone="teal">{ROLE_LABEL[u.role]}</Badge>
                      {u.customized && <Badge tone="warning">Personalizado</Badge>}
                    </span>
                  ),
                },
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
                    {u.role !== 'administrador' && (
                      <Button variant="secondary" size="sm" onClick={() => setCustomizing(u)}>
                        Permisos
                      </Button>
                    )}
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
      {customizing && <PermissionsDialog user={customizing} onClose={() => setCustomizing(null)} />}
      {editing && <UserDialog user={editing === 'nuevo' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

export function PermissionMatrix() {
  return (
    <Card>
      <CardHeader
        title="Plantilla de cada perfil"
        description="Lo que cada perfil puede hacer de entrada. Los ajustes de una persona no cambian la plantilla."
      />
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

const PERMISSION_LABEL = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.permission, i.label])),
) as Record<Permission, string>

/** Permisos de una persona: parte de la plantilla de su perfil y guarda lo que se agregue o se quite. */
function PermissionsDialog({ user, onClose }: { user: AppUser; onClose: () => void }) {
  const gateway = useGateway()
  const qc = useQueryClient()
  const toast = useToast()
  const template = ROLE_PERMISSIONS[user.role]
  const [selected, setSelected] = useState(user.permissions)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { added, removed } = permissionChanges(user.role, selected)
  const custom = added.length + removed.length > 0
  const save = useMutation({
    mutationFn: () => gateway.users.setPermissions(user.userId, custom ? selected : null),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      toast.success(
        'Permisos guardados',
        `${user.displayName}: rigen de inmediato. Si tiene la aplicación abierta, que la recargue.`,
      )
      onClose()
    },
    onError: (e) => setError(toAppError(e).message),
  })
  const toggle = (permission: Permission, on: boolean) => {
    const next = togglePermission(selected, permission, on)
    const also = (on ? next.filter((p) => !selected.includes(p)) : selected.filter((p) => !next.includes(p)))
      .filter((p) => p !== permission)
      .map((p) => `«${PERMISSION_LABEL[p]}»`)
    setSelected(next)
    setNotice(also.length > 0 ? `También se ${on ? 'activó' : 'quitó'}: ${also.join(', ')}.` : '')
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={`Permisos de ${user.displayName}`}
      description={`Parte del perfil ${ROLE_LABEL[user.role]}. Marque lo que esta persona puede hacer.`}
      footer={
        <>
          {custom && (
            <Button
              variant="ghost"
              onClick={() => {
                setSelected(template)
                setNotice('Se restableció la plantilla del perfil. Falta guardar.')
              }}
            >
              Restablecer plantilla
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Guardar permisos
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p
          role="status"
          className="sticky top-0 z-10 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-700"
        >
          {notice ||
            (custom ? `${added.length} agregados y ${removed.length} quitados.` : 'Igual a la plantilla del perfil.')}
        </p>
        {error && <Alert tone="danger">{error}</Alert>}
        {PERMISSION_GROUPS.map((group) => (
          <fieldset key={group.title}>
            <legend className="mb-1 text-xs font-semibold tracking-wide text-ink-600 uppercase">{group.title}</legend>
            {group.items
              .filter((i) => !FIXED_PERMISSIONS.includes(i.permission))
              .map((i) => {
                const on = selected.includes(i.permission)
                const base = template.includes(i.permission)
                // Sin ficha de personal vinculada no habría nada que mostrarle.
                const locked = i.permission === 'records.all' && !user.staffId
                return (
                  <label
                    key={i.permission}
                    className="flex min-h-10 items-center gap-3 border-b border-ink-100 py-1.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="size-4 shrink-0"
                      checked={on}
                      disabled={locked}
                      onChange={(e) => toggle(i.permission, e.target.checked)}
                    />
                    <span className="flex-1">{i.label}</span>
                    {on !== base && <Badge tone={on ? 'success' : 'danger'}>{on ? 'Agregado' : 'Quitado'}</Badge>}
                  </label>
                )
              })}
          </fieldset>
        ))}
        <p className="text-xs text-ink-500">
          Administrar usuarios es exclusivo del perfil Administrador. Si cambia el perfil de esta persona, sus permisos
          vuelven a la plantilla del perfil nuevo.
          {user.permissionsChangedAt &&
            ` Último cambio: ${formatDateTime(user.permissionsChangedAt)}${user.permissionsChangedBy ? `, por ${user.permissionsChangedBy}` : ''}.`}
        </p>
      </div>
    </Dialog>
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
        {user?.customized && role !== user.role && (
          <Alert tone="warning">Al cambiar de perfil se pierden sus permisos personalizados.</Alert>
        )}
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
