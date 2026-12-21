import { describe, expect, it } from 'vitest'
import { TABLE_QUERY_KEYS } from './useRealtimeSync'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Tablas que alguna migración agrega a la publicación supabase_realtime. */
function publishedTables(): string[] {
  const tables = new Set<string>()
  for (const sql of Object.values(migrations)) {
    // Solo los bloques DO que agregan tablas a la publicación (no otros bucles, p. ej. de RLS).
    for (const doBlock of sql.split(/\bdo \$\$/).filter((b) => b.includes('alter publication supabase_realtime'))) {
      const body = doBlock.split('$$;')[0]!
      for (const block of body.matchAll(/foreach t in array array\[([\s\S]*?)\]/g)) {
        for (const m of block[1]!.matchAll(/'([a-z_]+)'/g)) tables.add(m[1]!)
      }
    }
  }
  return [...tables]
}

describe('sincronización entre dispositivos', () => {
  it('cada tabla publicada en Realtime invalida al menos una consulta', () => {
    const tables = publishedTables()
    expect(tables.length).toBeGreaterThan(18)
    for (const table of ['appointments', 'appointment_reminders', 'patients', 'staff_schedules']) {
      expect(tables).toContain(table)
    }
    for (const table of tables) expect(TABLE_QUERY_KEYS[table], table).toBeDefined()
  })
})
