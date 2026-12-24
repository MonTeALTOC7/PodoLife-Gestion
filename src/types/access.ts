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
  | 'cash.read'
  | 'cash.operate'
  | 'cash.authorize'
  | 'finance.read'
  | 'finance.write'
  | 'payroll.read'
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
  'cash.read',
  'cash.operate',
  'cash.authorize',
  'finance.read',
  'finance.write',
  'payroll.read',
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
      { permission: 'cash.read', label: 'Consultar cajas y arqueos' },
      { permission: 'cash.operate', label: 'Abrir, mover, contar y cerrar caja' },
      { permission: 'cash.authorize', label: 'Autorizar cierres con diferencia' },
    ],
  },
  {
    title: 'Finanzas y administración',
    items: [
      { permission: 'finance.read', label: 'Consulta financiera (reportes, compras, gastos)' },
      { permission: 'finance.write', label: 'Registrar compras, gastos y planilla' },
      { permission: 'payroll.read', label: 'Ver salarios y planilla' },
      { permission: 'catalog.write', label: 'Modificar catálogos y tarifas' },
      { permission: 'settings.write', label: 'Configuración de la clínica' },
      { permission: 'users.manage', label: 'Administrar usuarios y perfiles' },
    ],
  },
]

export interface Access {
  userId: string
  role: Role
  displayName: string
  permissions: readonly Permission[]
  /** Ficha de personal vinculada (perfil técnico). */
  staffId?: string | null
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
