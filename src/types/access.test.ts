import migration from '../../supabase/migrations/20261225000100_caja_controles_roles.sql?raw'
import individual from '../../supabase/migrations/20261227000100_permisos_individuales.sql?raw'
import { describe, expect, it } from 'vitest'
import {
  FIXED_PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_REQUIRES,
  permissionChanges,
  ROLE_PERMISSIONS,
  togglePermission,
  type Role,
} from './access'

/** La matriz de la interfaz debe ser idéntica a la que siembra la migración (la base de datos es la autoridad). */
function sqlMatrix(): Record<Role, string[]> {
  const sql = migration
  const out: Partial<Record<Role, string[]>> = {}
  for (const m of sql.matchAll(/select '(\w+)', p from unnest\(array\[([\s\S]*?)\]\) p/g)) {
    out[m[1] as Role] = [...m[2]!.matchAll(/'([\w.]+)'/g)].map((x) => x[1]!)
  }
  // Permisos añadidos después: siempre desde filas explícitas ('perfil', 'permiso').
  const later = individual.match(/insert into public\.role_permissions[^;]*;/)![0]
  for (const m of later.matchAll(/\('(\w+)', '([\w.]+)'\)/g)) out[m[1] as Role]!.push(m[2]!)
  return out as Record<Role, string[]>
}

describe('matriz de permisos', () => {
  it('coincide con la migración para los tres perfiles', () => {
    const sql = sqlMatrix()
    for (const role of ['administrador', 'recepcion', 'tecnico'] as const) {
      expect([...ROLE_PERMISSIONS[role]].sort(), role).toEqual([...sql[role]].sort())
    }
  })
  it('recepción y técnico nunca reciben permisos financieros sensibles', () => {
    const sensitive = ['payroll.read', 'finance.read', 'cash.authorize', 'settings.write', 'users.manage', 'sales.void']
    for (const role of ['recepcion', 'tecnico'] as const) {
      for (const p of sensitive) expect(ROLE_PERMISSIONS[role]).not.toContain(p)
    }
  })
})

describe('permisos individuales', () => {
  const rules = [
    ...individual
      .match(/insert into public\.permission_rules[^;]*;/)![0]
      .matchAll(/\('([\w.]+)', (true|false), '\{([^}]*)\}'\)/g),
  ].map((m) => ({ permission: m[1]!, customizable: m[2] === 'true', requires: m[3] ? m[3].split(',') : [] }))

  it('las reglas de la interfaz coinciden con las de la base', () => {
    expect(rules.map((r) => r.permission).sort()).toEqual([...ROLE_PERMISSIONS.administrador].sort())
    expect(
      rules
        .filter((r) => !r.customizable)
        .map((r) => r.permission)
        .sort(),
    ).toEqual([...FIXED_PERMISSIONS].sort())
    for (const r of rules) {
      expect([...(PERMISSION_REQUIRES[r.permission as keyof typeof PERMISSION_REQUIRES] ?? [])], r.permission).toEqual(
        r.requires,
      )
    }
    // Todo lo ajustable aparece en la pantalla.
    const shown = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.permission as string))
    for (const r of rules) if (r.customizable) expect(shown).toContain(r.permission)
  })

  it('activar arrastra lo necesario y quitar retira lo que depende', () => {
    const on = togglePermission(ROLE_PERMISSIONS.tecnico, 'finance.write', true)
    expect(permissionChanges('tecnico', on).added.sort()).toEqual(
      ['cash.read', 'finance.read', 'finance.write', 'inventory.read', 'records.all', 'sales.read'].sort(),
    )
    const off = togglePermission(ROLE_PERMISSIONS.recepcion, 'cash.read', false)
    expect(permissionChanges('recepcion', off)).toEqual({
      added: [],
      removed: expect.arrayContaining(['cash.read', 'cash.operate', 'sales.write']) as unknown,
    })
    expect(permissionChanges('recepcion', off).removed).toHaveLength(3)
  })

  it('cualquier secuencia de cambios deja una combinación completa', () => {
    const all = ROLE_PERMISSIONS.administrador.filter((p) => !FIXED_PERMISSIONS.includes(p))
    for (const role of ['recepcion', 'tecnico'] as const) {
      let current = ROLE_PERMISSIONS[role]
      for (let i = 0; i < 400; i++) {
        const p = all[(i * 7 + (i >> 3)) % all.length]!
        current = togglePermission(current, p, !current.includes(p))
        for (const x of current) for (const d of PERMISSION_REQUIRES[x] ?? []) expect(current).toContain(d)
      }
    }
  })
})
