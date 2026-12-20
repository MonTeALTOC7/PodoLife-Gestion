/**
 * Carga inicial de catálogos — proceso de configuración PRIVADO.
 *
 *   node scripts/import/cli.ts <fuente.xlsx> [--desde AAAA-MM-DD] [--divisor 30]
 *        [--reglas private/reglas.json] [--salida private/plan.json] [--aplicar]
 *
 * Sin --aplicar solo valida y muestra el plan (no escribe en la base).
 * Con --aplicar requiere SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el entorno local
 * (nunca en el repositorio) y la autorización del propietario.
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parseArgs } from 'node:util'
import { extractCatalog, type Issue } from './extract.ts'
import { payloadSchema, type ImportPayload } from './payload.ts'
import { readWorkbook } from './workbook.ts'

const EXPECTED_PROJECT_REF = 'ahovrulqrbrsrwsflqfs'

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      desde: { type: 'string' },
      divisor: { type: 'string', default: '30' },
      reglas: { type: 'string' },
      salida: { type: 'string' },
      aplicar: { type: 'boolean', default: false },
    },
  })
  const file = positionals[0]
  if (!file) throw new Error('Indique la ruta del archivo .xlsx aprobado.')
  const validFrom = values.desde ?? new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom)) throw new Error('--desde debe tener formato AAAA-MM-DD.')

  const bytes = await readFile(file)
  const checksum = createHash('sha256').update(bytes).digest('hex')
  const sheets = await readWorkbook(file)
  const { payload, issues } = extractCatalog(sheets, {
    sourceName: basename(file),
    checksum,
    validFrom,
    salaryDayDivisor: Number(values.divisor),
  })

  if (values.reglas) {
    payload.commission_rules = JSON.parse(await readFile(values.reglas, 'utf8')) as ImportPayload['commission_rules']
    issues.push({ severity: 'info', sheet: '—', message: `Reglas de comisión tomadas de ${values.reglas}.` })
  }

  const parsed = payloadSchema.safeParse(payload)
  if (!parsed.success) {
    for (const i of parsed.error.issues)
      issues.push({ severity: 'error', sheet: '—', message: `${i.path.join('.')}: ${i.message}` })
  }

  report(payload, issues)
  if (values.salida) {
    await writeFile(values.salida, JSON.stringify(payload, null, 2))
    console.log(`\nDocumento normalizado guardado en ${values.salida} (no versionar).`)
  }

  const errors = issues.filter((i) => i.severity === 'error')
  if (!values.aplicar) {
    console.log('\nSimulación: no se escribió nada. Use --aplicar con autorización del propietario.')
    process.exitCode = errors.length ? 1 : 0
    return
  }
  if (errors.length) throw new Error('Hay incidencias de severidad «error»: corrija la fuente antes de aplicar.')
  await apply(parsed.success ? parsed.data : payload)
}

function report(payload: ImportPayload, issues: Issue[]) {
  const products = payload.items.filter((i) => i.kind === 'producto').length
  console.log('Plan de carga inicial')
  console.log(`  Fuente:            ${payload.source_name} (sha256 ${payload.source_checksum.slice(0, 12)}…)`)
  console.log(`  Productos:         ${products} (con precio: ${payload.item_prices.length})`)
  console.log(`  Suministros:       ${payload.items.length - products}`)
  console.log(`  Servicios:         ${payload.services.length} (tarifas: ${payload.service_prices.length})`)
  console.log(`  Personal:          ${payload.staff_members.length}`)
  console.log(`  Reglas comisión:   ${payload.commission_rules.length}`)
  console.log(`\nIncidencias (${issues.length}):`)
  for (const i of issues) console.log(`  [${i.severity.toUpperCase()}] ${i.sheet}: ${i.message}`)
}

async function apply(payload: ImportPayload) {
  const url = process.env.SUPABASE_URL ?? ''
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  if (!url || !key) throw new Error('Defina SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el entorno local.')
  if (new URL(url).host !== `${EXPECTED_PROJECT_REF}.supabase.co`) {
    throw new Error(`SUPABASE_URL no corresponde al proyecto de Podo Life (${EXPECTED_PROJECT_REF}).`)
  }
  const response = await fetch(`${url}/rest/v1/rpc/admin_import_catalog`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload }),
  })
  const body = await response.text()
  if (!response.ok) throw new Error(`La carga fue rechazada (${response.status}): ${body}`)
  console.log('\nCarga aplicada. Resumen por entidad:')
  console.log(JSON.stringify(JSON.parse(body), null, 2))
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
