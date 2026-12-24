import migration from '../../supabase/migrations/20261225000100_caja_controles_roles.sql?raw'
import { describe, expect, it } from 'vitest'
import { ROLE_PERMISSIONS, type Role } from './access'

/** La matriz de la interfaz debe ser idéntica a la que siembra la migración (la base de datos es la autoridad). */
function sqlMatrix(): Record<Role, string[]> {
  const sql = migration
  const out: Partial<Record<Role, string[]>> = {}
  for (const m of sql.matchAll(/select '(\w+)', p from unnest\(array\[([\s\S]*?)\]\) p/g)) {
    out[m[1] as Role] = [...m[2]!.matchAll(/'([\w.]+)'/g)].map((x) => x[1]!)
  }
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
