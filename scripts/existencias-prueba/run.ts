/**
 * Ejecutor de la carga de existencias de prueba. Ingresa como la administradora (las operaciones exigen una
 * persona autenticada) y solo admite la pila local o el proyecto oficial de Podo Life.
 *
 *   node scripts/existencias-prueba/run.ts --destino local|nube [--accion revisar|aplicar|retirar]
 *        [--relacion <archivo.json>]
 *
 * Variables: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PODOLIFE_ADMIN_EMAIL, PODOLIFE_ADMIN_PASSWORD.
 * Solo imprime cantidades: nunca nombres, montos ni claves. La relación de lo cargado contiene
 * identificadores internos, cantidades y números de documento.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { runnerImport } from 'vite'
import type * as Gateway from '../../src/data/supabase-gateway.ts'
import type * as Carga from './carga.ts'
import { EXPECTED_PROJECT_REF, parseDestino } from '../supabase/target.ts'

const { values } = parseArgs({
  options: {
    destino: { type: 'string' },
    accion: { type: 'string', default: 'revisar' },
    relacion: { type: 'string' },
  },
})
const destino = parseDestino(values.destino)
const action = values.accion
if (action !== 'revisar' && action !== 'aplicar' && action !== 'retirar')
  throw new Error('--accion debe ser revisar, aplicar o retirar.')

const { SUPABASE_URL: url = '', SUPABASE_PUBLISHABLE_KEY: publishableKey = '' } = process.env
const { PODOLIFE_ADMIN_EMAIL: email = '', PODOLIFE_ADMIN_PASSWORD: password = '' } = process.env
const host = url ? new URL(url).hostname : ''
const allowed =
  destino === 'local' ? ['127.0.0.1', 'localhost'].includes(host) : host === `${EXPECTED_PROJECT_REF}.supabase.co`
if (!allowed) throw new Error('SUPABASE_URL no corresponde al destino indicado.')
if (!publishableKey || !email || !password)
  throw new Error('Faltan la clave publicable o las credenciales del administrador.')

const root = fileURLToPath(new URL('../..', import.meta.url))
const load = async <T>(id: string) =>
  (await runnerImport<T>(id, { root, resolve: { alias: { '@': `${root}src` } }, configFile: false })).module

const { createSupabaseGateway } = await load<typeof Gateway>('/src/data/supabase-gateway.ts')
const carga = await load<typeof Carga>('/scripts/existencias-prueba/carga.ts')

const gateway = createSupabaseGateway({ url, publishableKey })
await gateway.auth.signIn(email, password)
try {
  const result =
    action === 'revisar'
      ? await carga.preview(gateway)
      : action === 'aplicar'
        ? await carga.apply(gateway)
        : await carga.undo(gateway)
  if (values.relacion) writeFileSync(values.relacion, JSON.stringify(await carga.manifest(gateway), null, 2))
  console.log(JSON.stringify({ ...result, itemIdsToCount: undefined }, null, 2))
} finally {
  await gateway.auth.signOut()
}
