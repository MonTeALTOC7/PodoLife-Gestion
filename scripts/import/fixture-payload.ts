/**
 * Genera un documento de carga con datos FICTICIOS a partir del extractor real.
 * Lo usa supabase/tests/run-local.sh para verificar que el contrato JS ↔ SQL coincide.
 */
import { extractCatalog } from './extract.ts'

const { payload } = extractCatalog(
  [
    {
      name: 'PRODUCTOS VENTA',
      rows: [
        ['Producto', 'Precio'],
        ['Crema Ficticia', 100],
        ['Loción Ficticia', 50],
        ['Loción Ficticia', 60],
      ],
    },
    {
      name: 'INVENTARIO PODOLOGIA',
      rows: [
        ['Insumo', 'Unidad'],
        ['Guantes ficticios', 'Caja'],
        ['Crema Ficticia', 'Frasco'],
      ],
    },
    {
      name: 'PLANILLA',
      rows: [
        ['Nombre', 'Cargo', 'Salario'],
        ['Persona Ficticia', 'Podóloga', 9000],
        ['Otra Persona', 'Recepción', ''],
      ],
    },
    {
      name: 'CITAS JUNIO',
      rows: [
        ['Servicio', 'Monto'],
        ['Servicio Ficticio', 400],
      ],
    },
  ],
  { sourceName: 'fixture.xlsx', checksum: 'f'.repeat(64), validFrom: '2026-06-15', salaryDayDivisor: 30 },
)
payload.commission_rules.push({
  source_key: 'rule:producto-ficticia',
  name: 'Regla ficticia de producto',
  applies_to: 'producto',
  rate: 0.1,
  valid_from: '2026-06-15',
})
process.stdout.write(JSON.stringify(payload))
