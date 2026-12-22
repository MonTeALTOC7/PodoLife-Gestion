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

### Cobro de atenciones de días anteriores

Corrige la observación de auditoría: un cobro dejado «para después» ya no se pierde al cambiar el día.

**Qué se puede cobrar.**

| Cita | Hoy | Día anterior | Día futuro |
|---|---|---|---|
| Programada, confirmada, en atención | Sí | No | No: se cobra el día de la atención |
| Finalizada | Sí | **Sí** | — |
| Cancelada o no asistió | No | No | No |
| Con venta confirmada | No | No | No |

La regla vive en `chargeableOn` y `resolveAppointmentCharge` (`src/features/ventas/appointmentCharge.ts`). La base aplica las mismas protecciones en `create_sale`, que no cambió.

**Fechas.**

- La cita conserva su fecha y hora originales; cobrar no la modifica ni cambia su estado.
- La venta se registra en la fecha efectiva del cobro (`business_date` = hoy en la clínica). Entra en la caja abierta ese día y en el reporte de ventas de ese día.
- El precio sugerido es la tarifa vigente en la **fecha de la atención** (ver «Precio de atenciones atrasadas»). Puede ajustarse antes de cobrar.

**Dónde aparecen.**

- **Inicio**, tarjeta «Cobros pendientes», apartado «De días anteriores». Muestra la cantidad total y las 5 más recientes, cada una con la fecha de la atención, la hora, el servicio, el técnico y un distintivo: «Ayer» o «Hace N días» en ámbar, y en rojo a partir de 7 días. «Mostrar N más» despliega hasta 30. Si hay más, se indica cuántas y dónde cobrarlas.
- **Cita** (agenda o expediente). Distintivo «Cobro pendiente» y «Atrasado N días», con el botón «Cobrar».
- **Punto de venta.** `/ventas?cita=…` carga la atención con la leyenda «Cobro de la atención del {fecha}». Una cita ya cobrada, cancelada, sin asistencia o futura muestra un aviso y no se carga.

**Protecciones conservadas.**

- Estado: solo finalizadas en días anteriores; canceladas y no asistió se rechazan en pantalla y en la base.
- Duplicados: el punto de venta consulta la venta confirmada de esa cita (no solo las de hoy). La base lo garantiza con `sales_appointment_once` y el error `cita_cobrada`.
- Idempotencia: el `request_id` de cada cobro no cambió; un reintento devuelve la misma venta.
- Caja: el efectivo exige caja abierta, igual que hoy.
- Seguridad: las consultas usan la sesión del administrador y las políticas existentes; no hay funciones ni permisos nuevos.

### Precio de atenciones atrasadas

**Fuente.** Las tarifas tienen historial de vigencias (`service_price_versions`) y la base lo protege con el disparador `guard_effective_history`. Una vigencia pasada no se puede modificar ni eliminar, y toda vigencia nueva empieza hoy o en una fecha futura. Por eso el historial es una referencia confiable de la tarifa de cualquier día. La única excepción es la carga inicial autorizada (`app.importing`).

**Cómo se usa.**

- Al cobrar una atención de un día anterior, el punto de venta consulta el historial del servicio y sugiere la tarifa vigente en la fecha de la atención (`tariffOn` en `appointmentCharge.ts`). No se carga el cobro hasta tener esa respuesta.
- La línea muestra «Tarifa del {fecha}: C$X · vigente hoy C$Y». Si se edita el precio, agrega «precio ajustado».
- El precio sigue siendo editable, igual que en cualquier venta. La venta guarda el precio cobrado y, como referencia, la tarifa vigente el día del cobro (`catalog_price`).
- **Sin tarifa confiable.** Si no hay vigencia registrada para ese día, se sugiere la tarifa de hoy y aparece un aviso ámbar: «Sin tarifa registrada para la fecha de la atención». El cobro queda bloqueado hasta marcar «Revisé el precio de esta atención».
- Las atenciones de hoy no cambian: usan la tarifa de hoy.

### Cobros pendientes en el expediente

- El Inicio conserva la ventana de 180 días.
- El expediente del paciente tiene una sección «Cobros pendientes» con **todas** sus atenciones finalizadas sin venta confirmada, sin límite de antigüedad. Cada fila muestra fecha, servicio, técnico, «Atrasado N días» o «Hoy», y el botón «Cobrar».
- El historial de citas del expediente marca esas atenciones con «Cobro pendiente».
- Una venta anulada vuelve a dejar la atención pendiente.
- Para calcularlo se usan las citas y ventas del paciente, que el expediente ya cargaba. No hay consultas ni permisos nuevos.

### Comisiones de un cobro posterior

- La comisión se reconoce en la **fecha efectiva del cobro** (`business_date` de la venta), con la regla vigente ese día y sobre el precio cobrado. Entra en la planilla del período del cobro.
- El vínculo con la atención original ya existía: comisión → venta → `sales.appointment_id` → cita.
- El reporte de comisiones (pantalla, PDF y Excel) agrega al concepto «· atención del {fecha}» cuando la atención es de otro día. Las columnas no cambian.

### Sin migración

Las tres mejoras usan tablas, funciones y políticas existentes: el historial de tarifas, el vínculo venta–cita y el cálculo de comisiones de `confirm_sale`. Las vigencias, comisiones y ventas no cambiaron de estructura ni de reglas.

### Auditoría de la consulta de pendientes (sin migración)

La consulta es una sola petición acotada:

```
appointments?status=eq.finalizada&starts_at=gte.{hoy−180 días}&starts_at=lt.{hoy 00:00}
  &select=…,sales!left(id)&sales.status=eq.confirmada&sales=is.null
  &order=starts_at.desc,id.asc&limit=30          (Prefer: count=exact)
```

- **Anti-join en el servidor.** Excluye las citas con venta confirmada sin traer ventas al navegador.
- **Límites.** Ventana de 180 días y 30 filas como máximo; el total exacto viaja en `Content-Range`. Las atenciones más antiguas siguen cobrables desde la cita.
- **Índices existentes.** `appointments_starts_idx (starts_at)` acota el rango y `sales_appointment_once (appointment_id) where status = 'confirmada'` resuelve el anti-join. Por eso no hace falta migración.
- **Actualización.** Se invalida con los cambios en tiempo real de `appointments` y `sales`, igual que el resto de la agenda.
- **Verificación.** Se probó contra PostgREST local (v16.8). Devolvió solo las finalizadas sin cobrar, con el total correcto.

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

**Pruebas del cobro posterior.**

| Prueba | Cubre |
|---|---|
| `appointmentCharge.test.ts` (10) | Qué se cobra hoy, ayer, hace meses y en el futuro; cobrada, cancelada, servicio inactivo; rango acotado de la consulta y días de atraso |
| `qa-pending-charges.test.ts` (5) | Pendientes anteriores con límite y total; cobro al día siguiente con venta en la fecha del cobro y cita intacta; caja (fondo + cobro); reporte del día del cobro; reintento idempotente; doble cobro rechazado; anulación que vuelve a dejarla pendiente; canceladas y no asistió rechazadas |
| `cobro-desde-cita.test.tsx` (+6) | El punto de venta carga la atención de ayer con su fecha; rechaza inasistencia, cita futura y cita ya cobrada; el Inicio muestra «De días anteriores» con «Ayer» y el enlace de cobro; error de carga visible |
| `supabase/tests/test_cobro_posterior.sql` | Contra la función real `create_sale`: atención de ayer y de hace 40 días cobradas hoy (`business_date` = hoy, cita sin cambios, caja de hoy), idempotencia, `cita_cobrada`, cancelada y no asistió rechazadas, arqueo 500 + 580 + 580 cerrado sin diferencia |
| `tests/e2e/cobro-posterior.spec.ts` (3 proyectos) | Reloj controlado: día 1 «cobrar después»; día 2 el Inicio la lista con fecha y «Ayer» junto a una de hace 2 días; la cita conserva su hora y se marca «Atrasado 1 día»; se cobra; deja de estar pendiente y no admite otro cobro; arqueo del día 2 con 200 + 100 |

**Pruebas del precio histórico, el expediente y las comisiones.**

| Prueba | Cubre |
|---|---|
| `appointmentCharge.test.ts` (+6) | `tariffOn`: límites de vigencia, orden, día sin tarifa, tarifa sin valor; `uncharged`: la venta anulada deja pendiente y una atención de más de 180 días sigue listada |
| `qa-tarifa-historica.test.ts` (5) | **La tarifa cambia de C$100 a C$150 entre la atención y el cobro:** se sugiere 100; venta con precio 100 y tarifa de referencia 150; comisión en la fecha del cobro con base 100 y la fecha de la atención; ajuste a 120 con comisión sobre 120; venta sin cita sin fecha de atención; atención de hace 400 días fuera del Inicio, listada en el expediente, sin tarifa histórica y cobrable |
| `cobro-desde-cita.test.tsx` (+4) | Punto de venta con tarifa 100 frente a 150 de hoy y ajuste a 120; aviso y bloqueo sin tarifa hasta la revisión; expediente con pendientes de cualquier antigüedad y su enlace de cobro |
| `commission-concept.test.ts` (2) | Concepto con la fecha de la atención solo cuando difiere del cobro |
| `supabase/tests/test_tarifa_historica.sql` | Contra la base real: tarifa de hace 400 días = 500 y de hoy = 650; la vigencia pasada no se puede modificar; cobro a 500 (referencia 650) con comisión hoy sobre 500, ligada a la cita y visible en `report_commissions`; atención sin tarifa cobrada a 450; caja esperada 950 |
| `tests/e2e/cobro-posterior.spec.ts` (3 proyectos) | El día 2 la tarifa sube a C$150 en Servicios; el cobro de la atención del día 1 sugiere C$100 con la nota de tarifa; el expediente lista la pendiente con «Atrasado 2 días» sin desbordes |

**Jornada aislada del precio histórico.** Se usó el bundle de producción de la rama contra Supabase local, con datos ficticios. En la base **local** la tarifa del servicio pasó de C$500 a C$580 desde el 22 de diciembre.

1. El expediente lista las atenciones pendientes con su fecha y atraso.
2. La atención del 21 de diciembre se cobra a C$500, con la nota «vigente hoy C$580».
3. La del 18 de diciembre, sin tarifa registrada, muestra el aviso y no se cobra hasta marcar la revisión; se cobra a C$450.
4. En la base: precio cobrado 500 y 450, referencia 580; comisiones del 22 de diciembre sobre 500 y 450.
5. El reporte de comisiones muestra «atención del 21 dic 2026» y «atención del 18 dic 2026».

Resultado: 2/2 aprobadas, sin errores de consola ni peticiones a producción. Las capturas están en `docs/evidencia/refinamiento/tarifa-*.jpg`.

**Jornada aislada.** Se usó el bundle de producción de la rama contra Supabase local, con datos ficticios y sin tocar producción:

1. abrir la caja;
2. paciente A: atender, cobrar ahora con un producto adicional, comprobante y próxima cita;
3. paciente B: atender, cobrar después, pendiente visible en la cita y en el Inicio, próxima cita, cobro posterior sin volver a ofrecer la cita;
4. expediente con próxima cita y acceso de seguimiento;
5. ficha de personal con comisiones vigentes;
6. cierre de caja cuadrado;
7. finalizar atención y próxima cita en tableta y teléfono.

Resultado: 3/3 aprobadas. Las capturas están en `docs/evidencia/refinamiento/flujo-*.jpg`.

**Jornada aislada del cobro posterior.** Se usó el bundle de producción de la rama contra Supabase local, con todas las peticiones redirigidas a la pila local y ninguna fuga. En la base **local** se crearon dos atenciones finalizadas ficticias, una de ayer y otra de hace 10 días.

1. Teléfono: el Inicio muestra «De días anteriores · 2» con «Ayer» y «Hace 10 días», sin desbordes.
2. Escritorio: se abre la caja y se cobra la de hace 10 días desde el Inicio.
3. La de ayer se cobra desde la cita, que muestra su fecha original, «Cobro pendiente» y «Atrasado 1 día».
4. Ya no quedan pendientes. Abrir de nuevo el cobro de una cobrada muestra «ya fue cobrada».
5. En la base: una venta confirmada por cita, `business_date` = 2026-12-22, ligada a la caja del día; las citas conservan sus fechas (2026-12-12 y 2026-12-21) y su estado «finalizada».
6. Arqueo: el efectivo esperado de la pantalla coincide con `cash_session_summary`, y la caja se cierra con diferencia 0,00.

Resultado: 2/2 aprobadas, sin errores de consola. Las capturas están en `docs/evidencia/refinamiento/cobro-*.jpg`.

## 7. Riesgos

- El encabezado corrido y «Página X de Y» usan reglas `@page` de impresión, que Chrome y Edge respetan. Otros navegadores pueden omitir el encabezado corrido; el contenido y los totales no cambian.
- Las atenciones finalizadas con más de 180 días sin cobrar no aparecen en el Inicio; siguen cobrables desde la cita. La ventana es una constante (`PENDING_LOOKBACK_DAYS`) y puede cambiarse sin migración.
- El precio de una atención atrasada se sugiere con el historial de tarifas. La carga inicial autorizada (`app.importing`) puede escribir vigencias pasadas; fuera de ella, el historial no se puede alterar.
- Si no hay tarifa registrada para la fecha de la atención, se sugiere la de hoy con aviso y revisión obligatoria. El precio final depende de esa revisión.
- La venta guarda como referencia (`catalog_price`) la tarifa del día del cobro, no la de la atención. Los reportes de descuento frente a tarifa comparan contra la tarifa de ese día.
- Las comisiones de un cobro posterior se devengan en la fecha del cobro, con la regla vigente ese día, igual que la venta. Si se cobra en otro mes, la comisión entra en la planilla de ese mes.

## 8. Decisiones pendientes

1. Confirmar con la clínica qué hacer cuando una atención no tiene tarifa registrada para su fecha: hoy se sugiere la tarifa vigente y se exige revisión.
2. Tasas y topes de INSS e IR, si la clínica quiere calcularlos. Hacen falta los valores confirmados y la autorización para migrar.
3. Deducciones y bonos recurrentes por persona. Requiere migración.
4. Limpieza de la base de producción, que sigue sin ejecutarse según lo indicado.
