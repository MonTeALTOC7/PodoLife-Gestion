/**
 * Carga inicial de catálogos — proceso de configuración PRIVADO.
 *
 *   node scripts/import/cli.ts <fuente.xlsx> [--desde AAAA-MM-DD] [--divisor 30]
 *        [--reglas private/reglas.json] [--salida private/plan.json] [--diagnostico]
 *        [--aplicar --destino nube|local]
 *   node scripts/import/cli.ts --documento private/plan.json [--aplicar --destino nube|local]
 *
 * --resumen imprime solo conteos (para registros públicos como GitHub Actions).
 * --documento aplica un documento ya normalizado y revisado (salida de --salida) sin el Excel.
 * Sin --aplicar solo valida y muestra el plan (no escribe en la base).
 * --diagnostico muestra cómo se reconoció cada hoja (encabezados y columnas, sin datos de pacientes).
 * Con --aplicar requiere SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o SUPABASE_SECRET_KEY) en el
 * entorno (nunca en el repositorio). --destino local solo acepta la pila local de Supabase (127.0.0.1).
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parseArgs } from 'node:util'
import { extractCatalog, type Diagnostics, type Issue } from './extract.ts'
import { payloadSchema, type ImportPayload } from './payload.ts'
import { readWorkbook } from './workbook.ts'
import { parseDestino, request, resolveTarget, type Destino } from '../supabase/target.ts'

export { EXPECTED_PROJECT_REF } from '../supabase/target.ts'

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      desde: { type: 'string' },
      divisor: { type: 'string', default: '30' },
      reglas: { type: 'string' },
      salida: { type: 'string' },
      diagnostico: { type: 'boolean', default: false },
      aplicar: { type: 'boolean', default: false },
      destino: { type: 'string' },
      documento: { type: 'string' },
      resumen: { type: 'boolean', default: false },
    },
  })
  if (values.documento) return applyDocument(values.documento, values.aplicar, values.destino, values.resumen)
  const file = positionals[0]
  if (!file) throw new Error('Indique la ruta del archivo .xlsx aprobado (o --documento).')
  const validFrom = values.desde ?? new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom)) throw new Error('--desde debe tener formato AAAA-MM-DD.')
  const destino = values.aplicar ? parseDestino(values.destino) : null

  const bytes = await readFile(file)
  const checksum = createHash('sha256').update(bytes).digest('hex')
  const sheets = await readWorkbook(file)
  const { payload, issues, diagnostics } = extractCatalog(sheets, {
    sourceName: basename(file),
    checksum,
    validFrom,
    salaryDayDivisor: Number(values.divisor),
  })

  if (values.reglas) {
    const approved = JSON.parse(await readFile(values.reglas, 'utf8')) as ImportPayload['commission_rules']
    const keys = new Set(approved.map((r) => r.source_key))
    payload.commission_rules = [...payload.commission_rules.filter((r) => !keys.has(r.source_key)), ...approved]
    issues.push({ severity: 'info', sheet: '—', message: `Reglas aprobadas añadidas desde ${values.reglas}.` })
  }

  const parsed = payloadSchema.safeParse(payload)
  if (!parsed.success) {
    for (const i of parsed.error.issues)
      issues.push({ severity: 'error', sheet: '—', message: `${i.path.join('.')}: ${i.message}` })
  }

  if (values.diagnostico && !values.resumen) printDiagnostics(diagnostics)
  report(payload, issues, values.resumen)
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
  await applyPayload(parsed.success ? parsed.data : payload, destino!)
}

/** Valida y, con --aplicar, envía un documento normalizado previamente revisado. */
async function applyDocument(path: string, aplicar: boolean, destinoArg: string | undefined, brief: boolean) {
  const destino = aplicar ? parseDestino(destinoArg) : null
  const parsed = payloadSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
  if (!parsed.success) {
    for (const i of parsed.error.issues) console.error(`  [ERROR] ${i.path.join('.')}: ${i.message}`)
    throw new Error('El documento no cumple el contrato de carga.')
  }
  report(parsed.data, [], brief)
  if (!destino) {
    console.log('\nSimulación: no se escribió nada. Use --aplicar con autorización del propietario.')
    return
  }
  await applyPayload(parsed.data, destino)
}

function report(payload: ImportPayload, issues: Issue[], brief = false) {
  const products = payload.items.filter((i) => i.kind === 'producto').length
  const flags = payload.review_flags
  console.log('Plan de carga inicial')
  console.log(`  Fuente:              ${payload.source_name} (sha256 ${payload.source_checksum.slice(0, 12)}…)`)
  console.log(`  Productos:           ${products} (con precio: ${payload.item_prices.length})`)
  console.log(`  Insumos:             ${payload.items.length - products}`)
  console.log(`  Servicios:           ${payload.services.length} (tarifas: ${payload.service_prices.length})`)
  console.log(
    `  Personal:            ${payload.staff_members.length} (con base salarial: ${
      payload.staff_compensation.filter((c) => c.monthly_base_salary !== null).length
    })`,
  )
  console.log(`  Reglas de comisión:  ${payload.commission_rules.length}`)
  if (brief) {
    // Registros públicos (GitHub Actions): solo conteos, sin nombres, montos ni mensajes.
    console.log(`  Campos pendientes:   ${flags.length}`)
    const counts = new Map<string, number>()
    for (const i of issues) counts.set(i.severity, (counts.get(i.severity) ?? 0) + 1)
    console.log(`
Incidencias: ${[...counts].map(([k, n]) => `${k} ${n}`).join(', ') || 'ninguna'}`)
    return
  }
  for (const r of payload.commission_rules)
    console.log(`    · ${r.name}: ${Math.round(r.rate * 10000) / 100} % — ${r.notes ?? ''}`)
  console.log(`  Campos pendientes:   ${flags.length}`)
  for (const f of flags) console.log(`    · [${f.reason}] ${f.entity_key ?? 'general'} · ${f.field}: ${f.message}`)
  console.log(`\nIncidencias (${issues.length}):`)
  for (const i of issues) console.log(`  [${i.severity.toUpperCase()}] ${i.sheet}: ${i.message}`)
}

function printDiagnostics(d: Diagnostics) {
  console.log('Diagnóstico de estructura (solo encabezados; no incluye datos de pacientes)')
  for (const sheet of d.sheets) {
    console.log(`\n  Hoja ${sheet.sheet}: ${sheet.sections.length} sección(es)`)
    for (const s of sheet.sections) {
      console.log(`    Encabezado en fila ${s.headerRow}, ${s.dataRows} fila(s) de datos`)
      for (const c of s.columns) console.log(`      ${c.ref.padEnd(6)} ${c.label.padEnd(32)} → ${c.role}`)
    }
  }
  console.log('\n  Precios de productos observados:')
  // Una línea por producto y valor: las celdas que lo repiten se enumeran, no se cuentan como precios distintos.
  const grouped = new Map<string, { product: string; value: number; cells: string[] }>()
  for (const p of d.priceObservations) {
    const key = `${p.product}|${p.value}`
    const entry = grouped.get(key) ?? { product: p.product, value: p.value, cells: [] }
    entry.cells.push(p.where.replace(/^.*!/, ''))
    grouped.set(key, entry)
  }
  for (const g of grouped.values()) {
    const cells =
      g.cells.length > 4 ? `${g.cells.slice(0, 4).join(', ')} y ${g.cells.length - 4} más` : g.cells.join(', ')
    console.log(`    ${g.product}: ${g.value} (${cells})`)
  }
  console.log('\n  Evidencia de comisiones:')
  for (const e of d.commissionEvidence)
    console.log(
      `    ${e.target}${e.serviceName ? ` (${e.serviceName})` : ''}: ${Math.round(e.rate * 10000) / 100} % · ${e.where} · ${e.how}`,
    )
  console.log(`\n  Encabezados de CONTROL DE GASTOS: ${d.expenseHeaders.join(' | ') || '—'}\n`)
}

/** Envía el documento a public.admin_import_catalog con una clave de servicio del entorno. */
export async function applyPayload(payload: ImportPayload, destino: Destino, quiet = false) {
  const target = resolveTarget(destino)
  const summary = await request<Record<string, unknown>>(target, '/rest/v1/rpc/admin_import_catalog', {
    method: 'POST',
    body: JSON.stringify({ payload }),
  })
  if (!quiet) {
    console.log('\nCarga aplicada. Resumen por entidad:')
    console.log(JSON.stringify(summary, null, 2))
  }
  return summary
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
