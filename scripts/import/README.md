# Carga inicial de catálogos (proceso privado)

Crea en Supabase los catálogos de arranque a partir del Excel aprobado (período 15–29 de junio de 2026):
productos comerciales y sus precios, suministros clínicos, servicios, personal y base salarial.
Las reglas de comisión se cargan desde un archivo de reglas aprobado (no se infieren).

**No se cargan** citas, pacientes, cobros, ventas, gastos, pagos, saldos de inventario ni planillas
históricas. El Excel y el documento generado nunca se versionan (`*.xlsx`, `private/` están en `.gitignore`).

## Reglas

- Cada registro recibe un `source_key` estable derivado de su nombre. Repetir la carga actualiza solo
  los registros que el administrador **no** ha editado; nunca restaura valores antiguos.
- Un precio o salario se carga solo si es único e inequívoco. Si la fuente muestra valores distintos
  o texto, el valor queda pendiente y se informa como incidencia.
- Los servicios se crean **sin tarifa ni duración**: los importes observados en la agenda se informan
  para confirmación, no se asumen como tarifas.
- Los técnicos se infieren por cargo y deben verificarse.
- Todo se aplica en una sola transacción (`public.admin_import_catalog`), ejecutable solo con `service_role`.
  Cada ejecución queda registrada en `public.import_runs`.

## Uso

1. Simulación (no escribe nada):

   ```bash
   node scripts/import/cli.ts private/fuente.xlsx --desde 2026-06-15 --salida private/plan.json
   ```

   Revise el resumen y **todas** las incidencias con el propietario.

2. Reglas de comisión aprobadas (opcional), en `private/reglas.json`:

   ```json
   [
     {
       "source_key": "rule:productos",
       "name": "Comisión por venta de productos",
       "applies_to": "producto",
       "rate": 0.2,
       "valid_from": "2026-06-15"
     }
   ]
   ```

   Los porcentajes se registran como fracción (0.2 = 20 %) y deben estar validados antes de cargarse.

3. Aplicación, solo con autorización del propietario. Las credenciales se definen en la terminal local,
   nunca en archivos del repositorio:

   ```bash
   SUPABASE_URL=https://ahovrulqrbrsrwsflqfs.supabase.co SUPABASE_SERVICE_ROLE_KEY=… \
     node scripts/import/cli.ts private/fuente.xlsx --desde 2026-06-15 --reglas private/reglas.json --aplicar
   ```

   El proceso se niega a aplicar si hay incidencias de severidad «error» o si la URL no corresponde al
   proyecto de Podo Life.

## Pruebas

- `npm test` incluye pruebas del extractor con un libro sintético (datos ficticios).
- `npm run test:db` verifica que el documento generado por el extractor se carga en la función SQL y que
  una segunda carga es idempotente.
