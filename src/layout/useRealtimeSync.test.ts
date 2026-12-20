import { describe, expect, it } from 'vitest'
import { TABLE_QUERY_KEYS } from './useRealtimeSync'

const migrations = import.meta.glob('../../supabase/migrations/*_sincronizacion.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

describe('sincronización entre dispositivos', () => {
  it('cada tabla publicada en Realtime invalida al menos una consulta', () => {
    const sql = Object.values(migrations)[0] ?? ''
    const list = /foreach t in array array\[([\s\S]*?)\]/.exec(sql)?.[1] ?? ''
    const tables = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!)
    expect(tables.length).toBeGreaterThan(10)
    for (const table of tables) expect(TABLE_QUERY_KEYS[table], table).toBeDefined()
  })
})
