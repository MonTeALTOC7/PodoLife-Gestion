# Limpieza selectiva de datos de prueba

Para quitar lo que se registró **mientras se probaba** y dejar catálogos, personal, salarios, tarifas,
configuración, usuarios y los datos reales. **No se ha ejecutado.** La realiza quien da soporte, nunca la
clínica, y solo con autorización expresa de Carlos sobre una lista concreta.

## Primero: ¿hace falta borrar?

Anular desde la aplicación (venta, gasto, compra, adelanto, planilla) quita el efecto en totales, caja e
inventario, conserva el historial y no requiere nada de este documento. El borrado solo tiene sentido para
empezar la operación real sin registros de prueba a la vista.

## Procedimiento

1. Nadie usa la aplicación mientras dura.
2. Vista previa (solo lectura; contiene nombres e importes: **no subirla al repositorio**):

   ```bash
   psql "$DATABASE_URL" -X -f scripts/limpieza/vista-previa.sql > registros.txt
   ```

3. Carlos marca **cuáles** son de prueba. Nada se presume ficticio. La lista se guarda como `seleccion.csv`
   (fuera del repositorio), con las columnas `tipo,numero`. Tipos: `caja`, `venta`, `gasto`, `obligacion`,
   `compra`, `adelanto`, `planilla`, `inventario`, `cita` (identificador), `paciente` (código),
   `asistencia` (fecha).
4. Simulación: muestra cuántos registros se borrarían, hace el borrado y la conciliación dentro de una
   transacción y **la deshace**.

   ```bash
   DATABASE_URL="…" scripts/limpieza/limpiar.sh --seleccion seleccion.csv
   ```

5. Respaldo: ejecutar «Respaldo de la base de datos» en GitHub Actions. Cifra la copia y la restaura en una
   base aislada antes de darla por buena. Anotar el número de la ejecución.
6. Autorización de Carlos sobre el resultado de la simulación.
7. Ejecución (exige el respaldo correcto de las últimas 6 horas y escribir `BORRAR <filas>`):

   ```bash
   DATABASE_URL="…" scripts/limpieza/limpiar.sh --seleccion seleccion.csv --ejecutar --respaldo <número>
   ```

8. Comprobar en la aplicación: inicio, caja, inventario y reporte gerencial.

## Sin contraseña de la base: desde el editor SQL de Supabase

1. Vista previa: pegar en el editor solo la consulta (`select … order by tipo, numero;`) de
   `scripts/limpieza/vista-previa.sql` y descargar el resultado como CSV.
2. Con la lista marcada, generar `scripts/limpieza/para-editor.sh seleccion.csv > simulacion.sql` y ejecutarla.
   Termina a propósito con el mensaje «SIMULACIÓN CORRECTA, no se borró nada» y las cantidades.
3. Respaldo verificado y autorización de Carlos.
4. `scripts/limpieza/para-editor.sh seleccion.csv --ejecutar > ejecucion.sql` y ejecutarla. **Esta borra al
   correr**: no pide confirmación ni comprueba el respaldo, así que el paso 3 es obligatorio.

Ningún archivo generado se guarda en el repositorio.

## Reglas que aplica

- Cada registro elegido arrastra solo sus detalles (líneas, pagos, comisiones, movimientos de inventario).
- Si algo que se conserva depende de algo elegido (por ejemplo, una venta de una caja que se quiere borrar),
  no se borra nada y el mensaje indica el vínculo: hay que decidir si se incluye o se conserva todo.
- Inventario: solo se puede quitar el final de la historia de un artículo; las existencias se reconstruyen.
  Por eso no se puede borrar una existencia inicial ficticia si después hubo movimientos reales: se corrige
  con un conteo físico.
- Conciliación obligatoria: cajas cerradas, existencias y planillas deben cuadrar o se cancela.
- La numeración no se reinicia: un número usado no vuelve a aparecer.
- Las comisiones de ventas conservadas que estaban liquidadas en una planilla borrada vuelven a pendientes.

Probado con datos ficticios en `supabase/tests/limpieza_test.sh` (incluido en `npm run test:db`).
