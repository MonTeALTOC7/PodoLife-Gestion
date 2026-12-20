# Carga inicial de catálogos (proceso privado)

Crea en Supabase los catálogos de arranque a partir del Excel aprobado. El Excel y los documentos que
genera nunca se versionan (`*.xlsx`, `private/` están en `.gitignore`).

**No se cargan** pacientes, citas, cobros, ventas, gastos, pagos, saldos de inventario ni planillas
históricas: la clínica inicia operaciones desde cero, con los catálogos precargados.

## Estructura reconocida

El extractor localiza encabezados por el **rol** de cada columna (no por posición), admite encabezados
en dos filas, secciones repetidas en la misma hoja y celdas combinadas, y lee fórmulas.

| Hoja                    | Uso                                                                                                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRODUCTOS VENTA`       | Catálogo de productos comerciales (y su precio, si la hoja tiene columna de precio).                                                                                                                |
| `INVENTARIO PODOLOGIA`  | Catálogo de insumos clínicos (suministros).                                                                                                                                                         |
| `PLANILLA`              | Personal: «Nombre del Empleado» y «Monto de Salario Mensual». El divisor diario se detecta de la fórmula del salario diario (p. ej. `=C5/30`) o del cociente mensual/diario.                         |
| `CITAS JUNIO`           | Servicios (columnas de importes por servicio), precios de productos (columna de producto + precio, o columnas por producto), evidencia de comisiones y técnicos que atienden. Secciones repetidas. |
| `CONTROL DE GASTOS`     | Solo referencia: se informan sus encabezados para diseñar el módulo de gastos. No se importan gastos.                                                                                               |

## Reglas de exactitud

- Cada registro recibe un `source_key` estable. Repetir la carga **no duplica**: actualiza solo los
  registros que el administrador no ha editado y nunca restaura valores antiguos.
- **Precios de productos**: se cargan solo si son únicos e inequívocos. Si la fuente muestra valores
  distintos para un producto, o el nombre es ambiguo (p. ej. «Crema» sin más), no se elige ninguno.
- **Servicios**: se crean sin tarifa ni duración. Los importes observados se informan, no se asumen como tarifa.
- **Salarios**: se toman de «Monto de Salario Mensual»; si falta, queda pendiente.
- **Técnicos**: se infieren por cargo o por aparecer como «Atendido por» en las citas, y se marcan para confirmar.
- **Comisiones**: solo se cargan reglas verificables (porcentaje en etiqueta + fórmulas consistentes, o al
  menos dos fórmulas con el mismo porcentaje). Porcentajes distintos para el mismo destino quedan como
  «variable»; una sola observación queda «por confirmar». Los porcentajes no se fijan en el código.
- Todo valor ausente, contradictorio o inferido se registra en `catalog_review_flags`. La aplicación lo
  muestra en **Configuración → Pendientes de carga** y en cada catálogo, con los valores observados como
  sugerencias. Al guardar el valor, el pendiente se resuelve; una nueva carga no lo reabre.
- Todo se aplica en una transacción (`public.admin_import_catalog`), ejecutable solo con la clave de servicio.
  Cada ejecución queda en `public.import_runs`.

## Uso

1. Diagnóstico y simulación (no escribe nada):

   ```bash
   node scripts/import/cli.ts private/fuente.xlsx --desde 2026-06-15 --diagnostico --salida private/plan.json
   ```

   `--diagnostico` muestra cómo se reconoció cada hoja (solo encabezados, sin datos de pacientes).
   Revise el resumen y los campos pendientes con el propietario.

2. Reglas de comisión aprobadas adicionales (opcional), `--reglas private/reglas.json`:

   ```json
   [
     {
       "source_key": "rule:producto",
       "name": "Comisión por venta de productos",
       "applies_to": "producto",
       "rate": 0.2,
       "service_key": null,
       "valid_from": "2026-06-15",
       "notes": "Aprobada por el propietario"
     }
   ]
   ```

3. Aplicación, solo con autorización del propietario. Las claves se definen en la terminal, nunca en archivos:

   ```bash
   SUPABASE_URL=https://ahovrulqrbrsrwsflqfs.supabase.co SUPABASE_SECRET_KEY=… \
     node scripts/import/cli.ts private/fuente.xlsx --desde 2026-06-15 --aplicar --destino nube
   ```

   También puede aplicarse un documento ya revisado: `--documento private/plan.json --aplicar --destino nube`.
   Se rechaza si hay incidencias «error», si la URL no es la del proyecto de Podo Life (`--destino nube`)
   o no es la pila local (`--destino local`), o si se usa la clave publicable.

   Alternativa automatizada: el flujo manual **Supabase en la nube** de GitHub Actions (acción
   `carga-inicial`) aplica el documento guardado como secreto e imprime solo conteos (`--resumen`).

## Pruebas

- `npm test`: extractor sobre un libro **ficticio** con la estructura real
  (`fixtures/fuente-ficticia.ts`: 8 productos, 13 insumos, 7 precios inequívocos, 1 precio
  contradictorio, 1 producto ambiguo, 4 empleados con 3 salarios, 4 servicios, comisiones 20 % y 4 %).
- `npm run test:db`: contrato SQL e idempotencia sobre PostgreSQL local.
- `npm run test:supabase`: integración con la pila local de Supabase (autenticación, RLS, carga repetida
  que conserva ediciones y pendientes resueltos, Realtime).
