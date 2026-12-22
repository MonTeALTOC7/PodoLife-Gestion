# Refinamiento comercial y operativo

Rama `claude/refinamiento-comercial-operativo`, base `main` 6700402. Mantiene la navegación simplificada y la autoasignación de la sucursal y el almacén únicos. No incluye migraciones ni cambios en el motor financiero, la exportación Excel, credenciales, respaldos o sincronización.

## 1. Documentos imprimibles y PDF

### Diagnóstico

Cada documento armaba su propio encabezado con estilos sueltos:

- los reportes mostraban un título de texto sin logo;
- el arqueo y el kardex tenían maquetas distintas;
- las tablas tenían fondo gris y bordes redondeados que se pierden en blanco y negro;
- no había numeración de páginas ni encabezado repetido;
- algunos reportes cortaban el pie en una hoja aparte.

### Cambio

Se creó una plantilla común, `src/components/print/PrintDocument.tsx`, con tres variantes:

| Variante | Uso |
|---|---|
| `report` | Reportes, arqueo de caja, kardex, planilla completa |
| `receipt` | Comprobante de venta, compacto |
| `slip` | Comprobante salarial |

La plantilla incluye:

- el logo, el nombre, la dirección y el teléfono de la clínica;
- el título, el número del documento, el período y la fecha de emisión;
- el estado del documento (p. ej. «ANULADA — motivo»), con borde que se imprime en negro;
- indicadores destacados (`DocumentKpis`);
- tablas alineadas con totales diferenciados, y encabezados de tabla que se repiten en cada hoja;
- desde la segunda hoja, un encabezado corrido con la clínica y el documento;
- en cada hoja, «Página X de Y»;
- márgenes de impresión y fondo blanco.

El comprobante de venta conserva «Comprobante interno · no válido como factura fiscal». Una venta de 12 líneas cabe en una hoja.

### Verificación con datos ficticios

Se generaron con Chromium los mismos PDF con `main` (antes) y con la rama (después), sobre la misma base local ficticia. `conciliar.py` comparó todos los importes C$ de cada par.

| Documento | Hojas antes → después | Importes |
|---|---|---|
| Venta corta / larga (12 líneas) | 1 → 1 / 1 → 1 | idénticos |
| Arqueo corto / largo | 1 → 1 / 1 → 1 | idénticos |
| Kardex corto / largo | 1 → 1 / 3 → 3 | idénticos |
| Planilla un comprobante / todos | 1 → 1 / 5 → 5 | idénticos |
| Reporte de ventas vacío / mes | 1 → 1 / 2 → 2 | idénticos |
| Reporte de comisiones | 4 → 2 | idénticos; se agregan 4 indicadores ya calculados en pantalla |
| Compras y gastos corto / mes | 2 → 2 / 7 → 4 | idénticos |
| Existencias | 3 → 2 | idénticos más «Valor al costo» (C$154,972.34), que ya figuraba en pantalla |
| Movimientos | 10 → 8 | sin importes; mismas filas y totales |
| Rotación | 2 → 2 | idénticos |

La exportación Excel (`src/lib/export-excel.ts` y las hojas de cada reporte) no se modificó. Las comparaciones de la primera hoja de cada documento están en `docs/evidencia/refinamiento/documento-*.jpg`.

## 2. Finalizar la atención

Al pulsar «Finalizar», la cita muestra el panel «Siguiente paso» con dos opciones.

**«Cobrar ahora».** Abre el punto de venta con paciente, servicio, técnico y precio precargados. Se pueden agregar más servicios y productos antes de cobrar.

**«Cobrar después».** La cita queda marcada como «Cobro pendiente» y aparece en «Cobros pendientes» del Inicio hasta que se cobra.

Las protecciones existentes no cambian:

- la base admite una sola venta confirmada por cita (`sales_appointment_once`);
- rechaza el cobro de citas canceladas o de no asistencia;
- cobrar no cambia el estado de la cita.

**Limitación conservada.** La pantalla solo cobra citas del día (regla vigente en `resolveAppointmentCharge`), por eso el texto indica «Debe cobrarse hoy». Ampliarlo a días anteriores es una decisión pendiente (sección 6).

## 3. Próxima cita

La oferta «Agendar próxima cita» aparece en tres lugares:

- en la cita, después de finalizar;
- en el comprobante, después de cobrar;
- en el expediente del paciente, como «Nueva cita de seguimiento».

La oferta precarga paciente, servicio y técnico, todos editables. Usa la disponibilidad real de la agenda: horarios del técnico, bloqueos y citas que chocan.

**Sin ofertas duplicadas.** Si el paciente ya tiene una cita futura programada o confirmada, se muestra «Próxima cita ya agendada: …» en lugar de volver a ofrecerla. La jornada lo verifica: después de agendar desde la cita, el comprobante posterior ya no la ofrece.

**Reprogramar frente a seguimiento.** Siguen separados:

- reprogramar mueve la misma cita;
- el seguimiento crea una cita nueva, titulada «Próxima cita de seguimiento», y la atención anterior queda en el historial.

## 4. Personal: diagnóstico y propuesta

### Lo que existe y funciona

| Concepto | Dónde | Comportamiento |
|---|---|---|
| Salario base mensual y divisor diario | Ficha de la persona (lápiz) | Con vigencias: las pasadas son inmutables, la de hoy se corrige el mismo día, las futuras quedan programadas |
| Historial de salarios | Ficha de la persona | Muestra cada vigencia (histórica, vigente, programada) |
| Comisiones por servicio o producto | Configuración → Comisiones | Reglas generales o por persona, con vigencias y sin solaparse |
| Extras, otras deducciones y adelantos | Al preparar cada planilla | Monto manual con concepto por línea |
| Liquidación de comisiones | Planilla | Cada comisión se liquida una sola vez |
| Planilla aprobada | Planilla | Inmutable; guarda una copia del salario y del divisor usados |

### Mejora aplicada, sin migración

- La ficha de cada persona muestra sus «Comisiones vigentes», individuales y generales, con enlace para administrarlas.
- La ficha incluye una nota que explica qué se registra en la planilla y qué no se calcula.
- La pantalla Personal tiene accesos directos a «Comisiones» y «Planilla».

No se creó un módulo nuevo.

### Prueba de que cambiar el salario no altera planillas históricas

Prueba de integración contra la base local ficticia:

1. Se tomó una huella md5 de `payroll_lines`, `payroll_runs` y `commission_entries`.
2. Se corrigió la vigencia de hoy y se programó una futura (2027-02-01).
3. Las huellas no cambiaron (`planillaIntacta: true`).
4. La base rechazó un UPDATE y un DELETE directos sobre `payroll_lines`, y una vigencia con fecha pasada.

### Lo que no existe y requiere autorización

Ninguno de estos puntos se implementó. No se inventan tasas legales.

| Necesidad | Situación | Propuesta |
|---|---|---|
| INSS laboral y patronal, IR | No se calculan; los parámetros no están validados | Tabla de parámetros legales con vigencia (tasa, tope, tramos de IR), cargada solo con valores que la clínica confirme. Nueva columna calculada en la línea de planilla, guardada como copia al aprobar. Requiere migración. |
| Deducciones o bonos recurrentes por persona | Se ingresan a mano en cada planilla | Tabla de conceptos recurrentes por persona con vigencia, que precarga (sin imponer) la línea de planilla. Requiere migración. |
| Periodicidad por persona (quincenal / mensual) | La periodicidad es por planilla (hasta 92 días) | Mantenerla por planilla salvo que la clínica pague distinto a distintas personas. |

## 5. Revisión de calidad

Se revisaron en escritorio (1440 px), tableta (834 px) y teléfono (393 px):

- sin desbordes horizontales;
- sin errores de consola;
- sin peticiones fuera del entorno local.

**Defecto corregido.** Los parámetros de la próxima cita chocaban con los filtros de la agenda (`tecnico`, `sucursal`). Ahora usan `tecnico_cita` y `sucursal_cita`, y los filtros quedan intactos.

## 6. Pruebas

| Verificación | Resultado |
|---|---|
| Prettier, ESLint (`--max-warnings=0`), `tsc -b` | OK |
| Pruebas unitarias (Vitest) | ver PR |
| E2E (Playwright, 3 proyectos: escritorio, tableta, teléfono) | ver PR |

**Pruebas nuevas.**

- `follow-up.test.ts`: enlace precargado y detección de la próxima cita existente.
- `staff-rules.test.ts`: comisiones vigentes de una persona.
- `tests/e2e/atencion.spec.ts`: cobrar después con cita pendiente y próxima cita; cobrar ahora con producto adicional.

**Jornada aislada.** Se usó el bundle de producción de la rama contra Supabase local, con datos ficticios y sin tocar producción:

1. abrir la caja;
2. paciente A: atender, cobrar ahora con un producto adicional, comprobante y próxima cita;
3. paciente B: atender, cobrar después, pendiente visible en la cita y en el Inicio, próxima cita, cobro posterior sin volver a ofrecer la cita;
4. expediente con próxima cita y acceso de seguimiento;
5. ficha de personal con comisiones vigentes;
6. cierre de caja cuadrado;
7. finalizar atención y próxima cita en tableta y teléfono.

Resultado: 3/3 aprobadas. Las capturas están en `docs/evidencia/refinamiento/flujo-*.jpg`.

## 7. Riesgos

- El encabezado corrido y «Página X de Y» usan reglas `@page` de impresión, que Chrome y Edge respetan. Otros navegadores pueden omitir el encabezado corrido; el contenido y los totales no cambian.
- «Cobrar después» depende de que el cobro se haga el mismo día.

## 8. Decisiones pendientes

1. Permitir cobrar en la pantalla una cita finalizada de un día anterior. La base ya lo admite; hoy la pantalla solo cobra las del día.
2. Tasas y topes de INSS e IR, si la clínica quiere calcularlos. Hacen falta los valores confirmados y la autorización para migrar.
3. Deducciones y bonos recurrentes por persona. Requiere migración.
4. Limpieza de la base de producción, que sigue sin ejecutarse según lo indicado.
