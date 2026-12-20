/**
 * Genera el documento de carga a partir del libro FICTICIO con la estructura real de la fuente
 * (scripts/import/fixtures/fuente-ficticia.ts), pasando por la lectura .xlsx y el extractor reales.
 * Lo usan supabase/tests/run-local.sh y las pruebas de integración para verificar el contrato JS ↔ SQL.
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractCatalog } from './extract.ts'
import { writeFictitiousSource } from './fixtures/fuente-ficticia.ts'
import { payloadSchema, type ImportPayload } from './payload.ts'
import { readWorkbook } from './workbook.ts'

export async function fictitiousPayload(): Promise<ImportPayload> {
  const dir = await mkdtemp(join(tmpdir(), 'podolife-fixture-'))
  try {
    const file = join(dir, 'fuente-ficticia.xlsx')
    await writeFictitiousSource(file)
    const checksum = createHash('sha256')
      .update(await readFile(file))
      .digest('hex')
    const { payload } = extractCatalog(await readWorkbook(file), {
      sourceName: 'fuente-ficticia.xlsx',
      checksum,
      validFrom: '2026-06-15',
      salaryDayDivisor: 30,
    })
    return payloadSchema.parse(payload)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) process.stdout.write(JSON.stringify(await fictitiousPayload()))
