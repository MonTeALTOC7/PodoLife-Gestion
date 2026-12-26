/** Perfiles y permisos. La fuente de verdad es el backend (tabla role_permissions); esta matriz la refleja
 *  para la interfaz y el modo QA, y una prueba verifica que coincida con la migración. */
export type Role = 'administrador' | 'recepcion' | 'tecnico'

export type Permission =
  | 'catalog.read'
  | 'catalog.write'
  | 'clinic.read'
  | 'settings.write'
  | 'users.manage'
  | 'agenda.read'
  | 'agenda.write'
  | 'agenda.attend'
  | 'patients.read'
  | 'patients.write'
  | 'clinical.read'
  | 'clinical.write'
  | 'sales.read'
  | 'sales.write'
  | 'sales.void'
  | 'inventory.read'
  /** Entradas, salidas y ajustes de existencias (las compras usan finance.write). */
  | 'inventory.write'
  | 'cash.read'
  | 'cash.operate'
  | 'cash.authorize'
  | 'finance.read'
  | 'finance.write'
  | 'payroll.read'
  /** Personal, horarios, asistencia, adelantos, comisiones y planilla. */
  | 'payroll.write'
  /** Ver toda la agenda, pacientes y personal. Sin él (técnico) solo lo vinculado a su ficha. */
  | 'records.all'

export const ROLE_LABEL: Record<Role, string> = {
  administrador: 'Administrador',
  recepcion: 'Recepción y caja',
  tecnico: 'Técnico',
}

export const ROLE_DESCRIPTION: Record<Role, string> = {
  administrador: 'Acceso completo: finanzas, planilla, configuración, usuarios y autorizaciones.',
  recepcion: 'Agenda, pacientes, ventas y caja. Sin salarios, configuración, expediente clínico ni autorizaciones.',
  tecnico: 'Solo su agenda, sus atenciones y los pacientes que tiene asignados. Sin ventas, caja ni finanzas.',
}

const ALL: Permission[] = [
  'catalog.read',
  'catalog.write',
  'clinic.read',
  'settings.write',
  'users.manage',
  'agenda.read',
  'agenda.write',
  'agenda.attend',
  'patients.read',
  'patients.write',
  'clinical.read',
  'clinical.write',
  'sales.read',
  'sales.write',
  'sales.void',
  'inventory.read',
  'inventory.write',
  'cash.read',
  'cash.operate',
  'cash.authorize',
  'finance.read',
  'finance.write',
  'payroll.read',
  'payroll.write',
  'records.all',
]

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  administrador: ALL,
  recepcion: [
    'catalog.read',
    'clinic.read',
    'agenda.read',
    'agenda.write',
    'agenda.attend',
    'patients.read',
    'patients.write',
    'sales.read',
    'sales.write',
    'inventory.read',
    'cash.read',
    'cash.operate',
    'records.all',
  ],
  tecnico: [
    'catalog.read',
    'clinic.read',
    'agenda.read',
    'agenda.attend',
    'patients.read',
    'clinical.read',
    'clinical.write',
  ],
}

/** Permisos agrupados para mostrar la matriz. */
export const PERMISSION_GROUPS: { title: string; items: { permission: Permission; label: string }[] }[] = [
  {
    title: 'Agenda y pacientes',
    items: [
      { permission: 'agenda.read', label: 'Ver la agenda' },
      { permission: 'records.all', label: 'Ver todas las citas y pacientes (no solo los propios)' },
      { permission: 'agenda.write', label: 'Agendar, reprogramar y editar citas' },
      { permission: 'agenda.attend', label: 'Cambiar el estado de una atención' },
      { permission: 'patients.read', label: 'Consultar pacientes' },
      { permission: 'patients.write', label: 'Registrar y modificar pacientes' },
      { permission: 'clinical.read', label: 'Leer el expediente clínico' },
      { permission: 'clinical.write', label: 'Registrar notas clínicas' },
    ],
  },
  {
    title: 'Ventas y caja',
    items: [
      { permission: 'sales.read', label: 'Consultar ventas y comprobantes' },
      { permission: 'sales.write', label: 'Cobrar' },
      { permission: 'sales.void', label: 'Anular ventas' },
      { permission: 'inventory.read', label: 'Consultar existencias' },
      { permission: 'inventory.write', label: 'Registrar entradas, salidas y ajustes de inventario' },
      { permission: 'cash.read', label: 'Consultar cajas y arqueos' },
      { permission: 'cash.operate', label: 'Abrir, mover, contar y cerrar caja' },
      { permission: 'cash.authorize', label: 'Autorizar cierres con diferencia' },
    ],
  },
  {
    title: 'Finanzas y administración',
    items: [
      { permission: 'finance.read', label: 'Consulta financiera (reportes, compras, gastos)' },
      { permission: 'finance.write', label: 'Registrar y anular compras y gastos' },
      { permission: 'payroll.read', label: 'Ver personal, salarios y planilla' },
      { permission: 'payroll.write', label: 'Modificar personal, asistencia, adelantos, comisiones y planilla' },
      { permission: 'catalog.write', label: 'Modificar catálogos y tarifas' },
      { permission: 'settings.write', label: 'Configuración de la clínica' },
      { permission: 'users.manage', label: 'Administrar usuarios y perfiles' },
    ],
  },
]

/** Permisos que decide solo el perfil: el acceso básico y la administración de usuarios. */
export const FIXED_PERMISSIONS: readonly Permission[] = ['catalog.read', 'clinic.read', 'users.manage']

/** De qué otros permisos depende cada uno (réplica de permission_rules; una prueba verifica que coincida). */
export const PERMISSION_REQUIRES: Partial<Record<Permission, readonly Permission[]>> = {
  'agenda.write': ['agenda.read', 'patients.read', 'records.all'],
  'agenda.attend': ['agenda.read'],
  'patients.write': ['patients.read', 'records.all'],
  'clinical.read': ['patients.read'],
  'clinical.write': ['clinical.read'],
  'sales.read': ['patients.read', 'records.all'],
  'sales.write': ['sales.read', 'inventory.read', 'cash.read'],
  'sales.void': ['sales.read'],
  'inventory.write': ['inventory.read'],
  'cash.operate': ['cash.read'],
  'cash.authorize': ['cash.read'],
  'finance.read': ['sales.read', 'inventory.read', 'cash.read'],
  'finance.write': ['finance.read'],
  'payroll.read': ['records.all'],
  'payroll.write': ['payroll.read'],
  'catalog.write': ['records.all'],
}

/** Activa o desactiva un permiso junto con aquellos de los que depende (o que dependen de él). */
export function togglePermission(
  current: readonly Permission[],
  permission: Permission,
  on: boolean,
): readonly Permission[] {
  const next = new Set(current)
  const visit = (p: Permission) => {
    if (on) {
      next.add(p)
      for (const needed of PERMISSION_REQUIRES[p] ?? []) if (!next.has(needed)) visit(needed)
    } else {
      next.delete(p)
      for (const other of [...next]) if (PERMISSION_REQUIRES[other]?.includes(p)) visit(other)
    }
  }
  visit(permission)
  return [...next]
}

/** Diferencias de un usuario respecto de la plantilla de su perfil. */
export function permissionChanges(role: Role, permissions: readonly Permission[]) {
  const template = ROLE_PERMISSIONS[role]
  return {
    added: permissions.filter((p) => !template.includes(p)),
    removed: template.filter((p) => !permissions.includes(p)),
  }
}

export interface Access {
  userId: string
  role: Role
  displayName: string
  permissions: readonly Permission[]
  /** Ficha de personal vinculada (perfil técnico). */
  staffId?: string | null
  /** Tiene permisos distintos de la plantilla de su perfil. */
  customized?: boolean
}

export interface AppUser {
  userId: string
  email: string | null
  role: Role
  displayName: string
  isActive: boolean
  staffId: string | null
  /** La cuenta administradora original: no se modifica desde la aplicación. */
  protected: boolean
  /** Permisos efectivos cuando está activo: plantilla del perfil más sus ajustes. */
  permissions: readonly Permission[]
  customized: boolean
  permissionsChangedAt?: string | null
  permissionsChangedBy?: string | null
}

export interface AssignUserInput {
  email: string
  role: Role
  displayName: string
  staffId?: string | null
}

/** Alta de una cuenta nueva con su perfil. La contraseña es temporal: la persona puede cambiarla. */
export interface CreateUserInput extends AssignUserInput {
  password: string
}

export type PatientNoteKind = 'observacion' | 'seguimiento' | 'recomendacion'

export const NOTE_KIND_LABEL: Record<PatientNoteKind, string> = {
  observacion: 'Observación',
  seguimiento: 'Seguimiento',
  recomendacion: 'Recomendación',
}

export interface PatientNote {
  id: string
  patientId: string
  appointmentId: string | null
  kind: PatientNoteKind
  body: string
  followUpOn: string | null
  correctsId: string | null
  authorName: string
  createdAt: string
}

export interface PatientNoteInput {
  patientId: string
  appointmentId?: string | null
  kind: PatientNoteKind
  body: string
  followUpOn?: string | null
  correctsId?: string | null
}
