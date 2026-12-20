# Carga inicial de catálogos (proceso privado)

Crea en Supabase los catálogos de arranque a partir del Excel aprobado. El Excel y los documentos que
genera nunca se versionan (`*.xlsx`, `private/` están en `.gitignore`).

**No se cargan** pacientes, citas, cobros, ventas, gastos, pagos, saldos de inventario ni planillas
históricas: la clínica inicia operaciones desde cero, con los catálogos precargados.

## Estructura reconocida

El extractor localiza encabezados por el **rol** de cada columna (no por posición), admite encabezados
en dos filas, secciones repetidas en la misma hoja y celdas combinadas, y lee fórmulas.

Estructura real de `CITAS JUNIO` (verificada en la auditoría del libro original y reproducida con datos
ficticios en `fixtures/fuente-ficticia.ts`):

- **Cuatro bloques** con pares de encabezado en las filas 7/8, 66/67, 110/111 y 125/126.
- **Primera fila del par**: nombres comerciales de producto en H:O, con alias del libro
  («Crema sebo» / «Acrema sebo» → `CREMA CEBO`; «Spray 100ml» / «Spray FMC 100ml» → `SPRAY PEQ`;
  «Crema» → crema hidratante solo si la otra crema del mismo bloque ya está resuelta).
- **Segunda fila del par** (encabezado mixto): rótulos en A:G y P:R, y **precios unitarios numéricos**
  en H:O. Una fila con números no se rechaza como encabezado si sus números están bajo los productos.
- **Servicios** en D/E/F: «Monto Servicio Pódologia», «Monto Servicio Manicuire y Pedicuire»,
  «Esmaltado Gel» y, en el bloque de masajes, «Monto Servicio Masajes». Se normalizan a 4 servicios
  únicos antes de la regla genérica de «monto/importe»; los importes de cada atención no son tarifas.
- **Títulos de técnica** combinados (p. ej. `A109:R109`): se leen una sola vez (las copias de la
  combinación se ignoran) y no cuentan como encabezado ni como servicio.
- **Fórmulas**: P (`=H9*160+…+O9*300`) y R (`*20%`) contrastan los precios del encabezado; Q trae las
  comisiones de servicio (15 / 40 / 50 %) y P148 aplica 4 % sobre los agregados de P. Las filas de
  totales (`SUM`) no aportan precios ni tasas.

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
- **Precios de productos**: se cargan solo si son únicos e inequívocos entre el encabezado y los
  multiplicadores de las fórmulas. Si difieren (crema de sebo: 920 en el encabezado, 300 en la fórmula),
  o el nombre es ambiguo, no se elige ninguno y queda «conflicto». Una columna que una fórmula multiplica
  por un precio contiene cantidades: sus valores nunca se toman como precios.
- **Servicios**: se crean sin tarifa ni duración. Los importes observados se informan, no se asumen como tarifa.
- **Salarios**: se toman de «Monto de Salario Mensual»; si falta, queda pendiente.
- **Técnicos**: se infieren por cargo o por aparecer como «Atendido por» en las citas, y se marcan para confirmar.
- **Comisiones**: cada celda cuenta una sola vez (las copias de celdas combinadas no multiplican la
  evidencia).
  - Productos: se carga la regla si el porcentaje es explícito (etiqueta) o consistente en al menos dos
    celdas distintas (20 % en R).
  - Servicios: **nunca** se activa una regla uniforme desde la fuente; las tasas observadas en Q quedan
    como pendientes («variable» o «por confirmar») para definirlas en Configuración.
  - Equipo: el 4 % aplicado sobre agregados (P148) se carga como **propuesta inactiva**
    (`is_active = false`) con el pendiente «Activación»: confirmar la base de cálculo y activarla.
  - Porcentajes distintos para el mismo destino quedan como «conflicto». Los porcentajes no se fijan en el
    código, y no se deducen salarios de importes históricos.
- **Incidencia bloqueante**: si el libro se reconoce pero no se obtiene ningún precio de producto o ningún
  servicio, se informa un error y la carga no se aplica.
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
  (`fixtures/fuente-ficticia.ts`: 4 bloques en las filas reales, encabezado mixto, títulos combinados,
  alias, fórmulas P/Q/R y P148; resultado esperado: 8 productos, 13 insumos, 7 precios inequívocos y
  1 conflicto, 4 empleados con 3 salarios, 4 servicios, 20 % de productos activo, 4 % de equipo
  propuesto inactivo, sin reglas de servicio y sin registros históricos). Incluye casos de regresión:
  encabezado mixto, «Crema» ambigua, pérdida de precios o servicios, títulos combinados y evidencia
  duplicada por combinación.
- `npm run test:db`: contrato SQL e idempotencia sobre PostgreSQL local.
- `npm run test:supabase`: integración con la pila local de Supabase (autenticación, RLS, carga repetida
  que conserva ediciones y pendientes resueltos, Realtime).
